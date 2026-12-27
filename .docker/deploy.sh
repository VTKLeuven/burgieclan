#!/usr/bin/env bash
#
# Deploys the production compose stack without the site going down (see "Zero-downtime deploys" in
# PRODUCTION.md). Run in the deploy directory, next to docker-compose.prod.yml and nginx.conf, with
# IMAGE_TAG set; .github/workflows/deploy.yaml downloads all three and runs it.
#
# backend and frontend roll: a new container starts beside the old one, and only once it is healthy
# (and, for the backend, has migrated the database) does nginx send requests to it. The old one then
# finishes what it was doing and goes. Everything else (db, nginx, collab, worker, zip-worker,
# oer-worker, gotenberg) is only recreated when its image or settings changed, which for the database
# is hardly ever. A new service has to be added to both `compose up` lists below, or it never starts.
#
# Anything that fails before nginx is switched leaves the old containers serving as they were.

set -euo pipefail

COMPOSE_FILE=${COMPOSE_FILE:-docker-compose.prod.yml}
# How long a container that no longer gets new requests may finish the ones it has.
DRAIN_SECONDS=${DRAIN_SECONDS:-15}
# The backend clears and warms its cache before it answers, and is checked every 30 seconds.
HEALTH_TIMEOUT=${HEALTH_TIMEOUT:-300}

compose() { docker compose -f "$COMPOSE_FILE" "$@"; }
name_of() { docker inspect -f '{{.Name}}' "$1" | sed 's|^/||'; }

# A Symfony console command in the given backend container. As www-data: run as root, it would
# leave a cache in var/cache/prod that PHP-FPM cannot write to.
console() {
    local container=$1
    shift
    docker exec -u www-data "$container" php bin/console "$@" < /dev/null
}

wait_healthy() {
    local id=$1 waited=0 status
    while :; do
        status=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id")
        case $status in
            healthy) return 0 ;;
            unhealthy | exited | dead)
                echo "❌ $(name_of "$id") is $status"
                docker logs --tail 100 "$id" || true
                return 1
                ;;
        esac
        if [ "$waited" -ge "$HEALTH_TIMEOUT" ]; then
            echo "❌ $(name_of "$id") was not healthy after ${HEALTH_TIMEOUT}s"
            docker logs --tail 100 "$id" || true
            return 1
        fi
        sleep 3
        waited=$((waited + 3))
    done
}

# What every deploy runs against the database, in the backend container that is about to serve.
backend_tasks() {
    local container=$1
    echo "Running database migrations..."
    console "$container" doctrine:migrations:migrate --no-interaction --allow-no-migration
    # Keep the ATHENS courses in line with backend/resources/athens/catalogue.json. Idempotent;
    # courses that left the catalogue are hidden, their reviews stay.
    echo "Importing the ATHENS catalogue..."
    console "$container" app:exchange:import-athens
    # Students share the same files: keep one per course, name and size.
    echo "Dropping duplicate Toledo files..."
    console "$container" app:toledo:drop-duplicates
    # Let this environment's frontend read the bucket: the PDF viewer loads files straight from it,
    # so previews fail without the CORS rule. Only adds origins.
    echo "Preparing the document bucket..."
    console "$container" app:s3:setup-bucket
    # A no-op once the keys exist, which is why www-data not being able to write config/jwt is fine
    # here. Generating them for real stays a manual, root, restart-afterwards step (PRODUCTION.md).
    echo "Generating JWT keys..."
    console "$container" lexik:jwt:generate-keypair --skip-if-exists
}

# Points nginx's upstream for a service at one container, by rewriting the line marked
# `# @service` in nginx.conf, and reloads it. A reload is graceful: requests already under way
# finish on the old workers. On a config nginx refuses, the previous file is put back.
point_nginx() {
    local service=$1 port=$2 target=$3
    cp nginx.conf nginx.conf.previous
    sed "s|^\([[:space:]]*\)server [^;]*; # @${service}\$|\1server ${target}:${port}; # @${service}|" \
        nginx.conf.previous > nginx.conf.next
    if ! grep -q "server ${target}:${port}; # @${service}\$" nginx.conf.next; then
        echo "❌ nginx.conf has no upstream line marked '# @${service}'"
        return 1
    fi
    # Into the same file rather than mv: nginx sees it through a bind mount of this inode.
    cat nginx.conf.next > nginx.conf
    rm nginx.conf.next
    if ! compose exec -T nginx nginx -t -q || ! compose exec -T nginx nginx -s reload; then
        cat nginx.conf.previous > nginx.conf
        echo "❌ nginx refused the new upstream for ${service}; it keeps the old one"
        return 1
    fi
}

roll() {
    local service=$1 port=$2 old new count
    old=$(compose ps -q "$service")
    count=$(printf '%s\n' "$old" | grep -c .)

    echo "▶ Starting a new ${service} next to the one serving..."
    compose up -d --no-deps --no-recreate --scale "${service}=$((count + 1))" "$service"
    new=$(compose ps -q "$service" | grep -vxF "$old" || true)
    if [ "$(printf '%s\n' "$new" | grep -c .)" -ne 1 ]; then
        echo "❌ Expected one new ${service} container, found: ${new:-none}"
        # shellcheck disable=SC2086 # one id per word
        [ -n "$new" ] && docker rm -f $new > /dev/null
        return 1
    fi

    if ! wait_healthy "$new"; then
        docker rm -f "$new" > /dev/null
        return 1
    fi
    if [ "$service" = backend ] && ! backend_tasks "$new"; then
        docker rm -f "$new" > /dev/null
        return 1
    fi
    if ! point_nginx "$service" "$port" "$(name_of "$new")"; then
        docker rm -f "$new" > /dev/null
        return 1
    fi

    echo "✅ nginx sends ${service} requests to $(name_of "$new"); letting the old one finish..."
    sleep "$DRAIN_SECONDS"
    # shellcheck disable=SC2086 # one id per word
    docker stop $old > /dev/null
    # shellcheck disable=SC2086
    docker rm $old > /dev/null
}

echo "Pulling images..."
compose pull

if [ -z "$(compose ps -q backend)" ] || [ -z "$(compose ps -q frontend)" ] || [ -z "$(compose ps -q nginx)" ]; then
    # A new server, or one whose stack was taken down: nothing to keep serving, so start it whole.
    echo "▶ No running stack found, starting all of it..."
    compose up -d --wait --wait-timeout "$HEALTH_TIMEOUT"
    backend_tasks "$(compose ps -q backend | head -n 1)"
else
    # A deploy that broke off halfway can leave a service stopped or gone, and nginx refuses every
    # reload while `collab` does not resolve: then no later deploy got past the backend either
    # (22 December 2026). So first start what is not running; what runs is left alone.
    echo "▶ Starting services that are not running..."
    compose up -d --no-deps --no-recreate --wait --wait-timeout "$HEALTH_TIMEOUT" db gotenberg worker zip-worker oer-worker collab
    roll backend 8080
    roll frontend 3000
    # The rest only changes when its image or settings did. collab stores every open document before
    # it stops, and the editors reconnect to the new one by themselves.
    old_collab=$(compose ps -q collab)
    echo "▶ Updating the other services where they changed..."
    compose up -d --no-deps --wait --wait-timeout "$HEALTH_TIMEOUT" db gotenberg worker zip-worker oer-worker collab nginx
    # nginx.conf re-resolves collab via Docker DNS every 10s, so reload immediately if collab was
    # recreated rather than waiting for the cached entry to expire.
    if [ "$old_collab" != "$(compose ps -q collab)" ]; then
        echo "▶ Reloading nginx for the new collab container..."
        compose exec -T nginx nginx -t -q && compose exec -T nginx nginx -s reload
    fi
fi

# The jq predicate is vacuously true for an empty list, so require at least one container.
if [ -n "$(compose ps -q)" ] && compose ps --format json | jq -s -e 'all(.Health // "" | IN("healthy", ""))' > /dev/null; then
    echo "✅ All containers healthy"
    compose ps
else
    echo "❌ Some containers unhealthy"
    compose ps
    compose logs --tail 200
    exit 1
fi

echo "Cleaning up old images..."
docker image prune -a -f
