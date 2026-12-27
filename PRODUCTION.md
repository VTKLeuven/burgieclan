# Production Deployment Guide

This document provides a comprehensive technical overview of the production deployment architecture, CI/CD pipeline, and operational procedures for the burgieclan application.

## Table of Contents

1. [Architecture Overview](#architecture-overview)
2. [Docker Images](#docker-images)
3. [CI/CD Pipeline](#cicd-pipeline)
4. [Configuration Files](#configuration-files)
5. [Environment Variables](#environment-variables)
6. [Maintenance & Operations](#maintenance--operations)
7. [Security](#security)
8. [Setting Up a New Server](#setting-up-a-new-server)

---

## Architecture Overview

### Service Topology

The production deployment uses a 9-container architecture orchestrated by Docker Compose:

```
Internet → External Reverse Proxy (HTTPS)
                    ↓
               nginx (port 8000)
         ┌──────────┼──────────┐
         ↓          ↓          ↓
  backend (8080)  frontend   collab (1234)
     ↑   │         (3000)      │
     │   ↓                     │
     │ db (5432) ←── worker    │
     │    ↑                    │
     │    ├── zip-worker       │
     │    └── oer-worker       │
     └──────────────────│──────┘
       load/store,      ↓ `converter` network (internal: no internet)
       signed      gotenberg (3000)
```

`worker` and `gotenberg` make the PDF previews of office documents; see
[Document previews (worker + Gotenberg)](#document-previews-worker--gotenberg). `zip-worker` builds
zip downloads (see `POST /api/zip` under the S3 notes below). `oer-worker` screens documents on Kenny when
`AI_API_URL` is set and the feature is switched on; see
[Document screening on Kenny](#document-screening-on-kenny-oer-worker).

### Port Mappings

| Service   | Internal Port | External Port | Purpose                          |
|-----------|---------------|---------------|----------------------------------|
| nginx     | 80            | 8000          | Main entry point (HTTP only)     |
| backend   | 8080          | -             | Symfony API (internal only)      |
| frontend  | 3000          | -             | Next.js app (internal only)      |
| collab    | 1234          | -             | Live editing, websocket (internal only) |
| db        | 5432          | -             | PostgreSQL (internal only)       |

**Note**: Only nginx exposes an external port. The external reverse proxy (e.g., Caddy) should handle HTTPS termination and forward to port 8000.

### Request Flow

1. **Client Request** → External reverse proxy (HTTPS)
2. **Reverse Proxy** → nginx container (port 8000, HTTP)
3. **nginx** routes based on path:
   - `/admin`, `/api`, `/uploads`, `/files`, `/build`, `/bundles` → **backend** (Symfony)
   - `/api/frontend` → **frontend** (Next.js Server Actions)
   - `/collab` → **collab** (websocket for live editing of exam reconstructions; `/collab/internal` is refused)
   - All other routes → **frontend** (Next.js pages)
4. **backend** connects to **db** for data persistence
5. **collab** never touches the database: it loads and stores documents through the backend's
   `/internal/collab/...` routes, and the backend calls its `/internal/documents/...` routes for
   rollbacks and locks. Both directions are HMAC-signed with `COLLAB_SECRET` (see `collab/README.md`).

### Health Checks

- **db**: `pg_isready` every 10s (5 retries, 30s start period)
- **backend**: HTTP check to `/api/healthcheck` every 30s (3 retries, 40s start period)
- **frontend**: Depends on backend health
- **collab**: HTTP check to `/health` every 30s; starts after the backend is healthy

### Logging

All services use JSON file logging with automatic rotation:
- **Max size per file**: 50MB
- **Max files retained**: 5 (250MB total per service)
- **Compression**: Enabled for rotated logs

---

## Docker Images

Images are hosted on GitHub Container Registry (GHCR) at `ghcr.io/vtkleuven/burgieclan/`.

### Backend Image

**Base**: `php:8.4-fpm-alpine3.23`

**Architecture**: Single container running both nginx and PHP-FPM
- nginx listens on port 8080 and forwards PHP requests to PHP-FPM on 127.0.0.1:9000
- PHP-FPM processes Symfony application

**Build Process** ([backend/.docker/production/Dockerfile](backend/.docker/production/Dockerfile)):
1. Install system dependencies (nginx, curl, git, PostgreSQL 18 client, libjpeg/libpng/libwebp)
2. Install PHP extensions (pdo_pgsql, zip, intl, opcache, gd, exif)
3. Install Composer dependencies (production only, optimized autoloader)
4. Install npm dependencies and build Webpack assets
5. Remove node_modules to reduce image size
6. Install Symfony bundle assets
7. Set proper file permissions (www-data user)

**Key Features**:
- OPcache enabled with JIT compilation for performance
- Static PHP-FPM process manager (configurable worker count)
- Health check via `/api/healthcheck` endpoint
- Startup script handles cache warming and directory permissions

**Image Size**: ~300MB (Alpine-based)

### Frontend Image

**Base**: `node:24-alpine`

**Architecture**: Multi-stage build producing Next.js standalone server

**Build Process** ([frontend/.docker/production/Dockerfile](frontend/.docker/production/Dockerfile)):

1. **Stage 1 (deps)**: Install dependencies
   - Copy package files
   - Run `npm ci` for exact dependency versions

2. **Stage 2 (builder)**: Build application
   - Copy dependencies from stage 1
   - Copy source code
   - Build Next.js application with `npm run build`
   - Sentry source maps uploaded during build (if SENTRY_AUTH_TOKEN provided)

3. **Stage 3 (runner)**: Production runtime
   - Copy built artifacts from builder
   - Install only `sharp` for image optimization
   - Run as non-root user (nextjs:nodejs)
   - Serve via Next.js standalone server

**Key Features**:
- Standalone output mode (includes only necessary dependencies)
- Non-root user execution for security
- Sharp for optimized image processing
- Build-time environment variable injection

**Image Size**: ~150MB (standalone build)

### Collab Image

**Base**: `node:24-alpine`

**Architecture**: Live-editing WebSocket server (Hocuspocus + Yjs) for exam reconstructions (`collab/Dockerfile`)
- Runs as non-root `node` user on internal port `1234`
- Capped at `mem_limit: 512m` with `stop_grace_period: 30s` so open documents flush cleanly to Symfony on shutdown
- Never connects to PostgreSQL directly; loads/stores documents via HMAC-signed internal calls using `COLLAB_SECRET`
- Health check via `GET /health`

---

## CI/CD Pipeline

### GitHub Actions Workflows

The deployment pipeline consists of 4 workflows in `.github/workflows/`:

#### 1. build-backend.yaml

**Trigger**: Called by deploy.yaml

**Purpose**: Build and push backend Docker image to GHCR

**Process**:
1. Checkout code
2. Set up Docker Buildx (for advanced build features)
3. Log in to GHCR using GitHub token
4. Extract image metadata (tags, labels)
5. Build and push image with build cache
6. Tag with branch name and commit SHA

**Build Arguments**:
- `APP_ENV=prod`
- `FRONTEND_URL` (from workflow input)

**Cache Strategy**: Registry cache to speed up subsequent builds

#### 2. build-frontend.yaml

**Trigger**: Called by deploy.yaml

**Purpose**: Build and push frontend Docker image to GHCR

**Process**: Similar to backend build

**Build Arguments**:
- `SENTRY_AUTH_TOKEN` (for source map upload)
- `NEXT_PUBLIC_FRONTEND_URL`
- `NEXT_PUBLIC_BACKEND_URL`

**Note**: Next.js environment variables must be set at build time, not runtime

#### 3. deploy_production.yml

**Trigger**: When a GitHub release is published

**Purpose**: Initiate production deployment

**Process**:
1. Calls deploy.yaml workflow
2. Sets environment to `production`
3. Sets URL to `https://burgieclan.vtk.be`

**Concurrency**: Only one production deployment at a time (no cancellation)

#### 4. deploy.yaml

**Trigger**: Called by deploy_production.yml (or other environment-specific workflows)

**Purpose**: Orchestrate complete build and deployment

**Process**:
1. **Build Phase** (parallel):
   - Call build-backend.yaml
   - Call build-frontend.yaml
   - Call build-collab.yaml

2. **Deploy Phase** (after builds complete):
   - Set up SSH access to production server
   - Connect via SSH and execute deployment script:
     - Set `IMAGE_TAG` environment variable based on environment (`production` or `dev`)
     - Download latest docker-compose.prod.yml, nginx.conf and deploy.sh
     - Log in to GHCR
     - Run `.docker/deploy.sh`, which rolls the stack over without downtime: see
       [Zero-downtime deploys](#zero-downtime-deploys)

#### Zero-downtime deploys

A deploy used to take the whole stack down (`down`, then `up --force-recreate`), and the site was
unreachable for about two minutes. `.docker/deploy.sh` keeps it up:

1. Pull the new images, and start any service that is not running (left behind by a deploy that broke
   off). Do not deploy the VTK website to production at the same time: it runs on the same server, and its
   `docker container prune` removes a container that is stopped for a moment while it is being recreated.
2. **backend**: start a second backend container beside the running one
   (`up --no-recreate --scale backend=2`) and wait until its health check passes. Run the migrations,
   the ATHENS import, the bucket setup and the JWT key check in that new container, then rewrite the
   line marked `# @backend` in `nginx.conf` to name it and reload nginx. A reload is graceful:
   requests already under way finish on the old nginx workers. After `DRAIN_SECONDS` (15) the old
   container is stopped and removed.
3. **frontend**: the same, with its health check on `/favicon.ico` (served by Next without going
   through the proxy, so it needs no backend and no login).
4. **db, gotenberg, worker, zip-worker, oer-worker, collab, nginx**: `up --no-deps`, which only recreates a service whose
   image or settings changed. The database is no longer restarted on every deploy. When collab's
   image changes it stores every open document before it stops, and editors reconnect by themselves.
   `nginx.conf` resolves `collab` dynamically through Docker's DNS (`127.0.0.11`, 10s TTL), and
   `deploy.sh` also reloads nginx immediately whenever `collab` is recreated so `/collab` never
   points at a dead container IP.

Why nginx names a container rather than the service: while two backends run, the service name
answers with both. Pointing nginx at the new one alone keeps a page and its scripts coming from the
same build and lets the old one finish before it stops. On a restart of nginx, the names in
`nginx.conf` still resolve, and a freshly downloaded `nginx.conf` uses the service names again,
which resolve to whatever is running.

If the new container never becomes healthy, or a migration fails, it is removed and the old one
keeps serving; the deploy fails. On a server without a running stack (first install, or after a
`down`) the script starts everything at once, like before.

Because the old code keeps running for a few seconds after a migration, a migration must not break
the code it replaces: add a column before using it, and drop one only a release after the code stopped
reading it.

backend and frontend have no `container_name` (Docker allows a fixed name only once). Find their
names with `docker compose -f docker-compose.prod.yml ps`, or address them by service:
`docker compose -f docker-compose.prod.yml logs backend`.

**Required Secrets**:
- `SSH_USER`: Server SSH username
- `SSH_HOST`: Server hostname/IP
- `SSH_PRIVATE_KEY`: SSH private key for authentication
- `GITHUB_TOKEN`: Automatically provided by GitHub

**Required Variables** (set in GitHub repository settings):
- `DEPLOY_DIR`: Deployment directory on server (e.g., `/opt/burgieclan`)
- `DATA_DIR`: Data directory path
- `JWT_DIR`: JWT keys directory path

### Image Tagging Strategy

Images are tagged with the name of the environment they were built for. The same tags apply to
all three images (`backend`, `frontend` and `collab`):

**Production Environment** (when release is published):
- `ghcr.io/vtkleuven/burgieclan/backend:latest`
- `ghcr.io/vtkleuven/burgieclan/backend:production`

**Development Environment** (when pushed to `main` branch):
- `ghcr.io/vtkleuven/burgieclan/backend:dev`

**Additional Tags** (all environments):
- **Commit SHA**: `ghcr.io/vtkleuven/burgieclan/backend:sha-abc1234`

The docker-compose.prod.yml uses the `IMAGE_TAG` environment variable to pull the correct image tag:
- Set to `production` for production deployments
- Set to `dev` for development deployments
- Defaults to `dev` if not specified

---

## Configuration Files

### docker-compose.prod.yml

**Location**: `.docker/docker-compose.prod.yml`

**Purpose**: Defines the production service stack

**Key Configuration**:

- **Image Tags**: Uses `${IMAGE_TAG:-dev}` for dynamic tag selection
  - Set `IMAGE_TAG=production` for production deployments
  - Set `IMAGE_TAG=dev` for development deployments
  - Defaults to `dev` if not specified
- **Restart Policy**: `unless-stopped` (auto-restart on crash, but not if manually stopped)
- **Volume Mounts**:
  - Backend: data directory, JWT directory, var directory (named volume)
  - Database: PostgreSQL data directory
- **Service Dependencies**:
  - backend depends on db (with health check)
  - frontend depends on backend (with health check)
  - nginx depends on backend and frontend
- **Environment Variables**: All sensitive values from `.env` file with validation (`?` operator)

**Reference**: See [.docker/docker-compose.prod.yml](.docker/docker-compose.prod.yml)

### Nginx (Reverse Proxy)

**Location**: `.docker/nginx.conf`

**Purpose**: Route requests between backend and frontend

**Key Features**:
- Routes `/api/frontend` to frontend (must come before backend routes)
- Routes admin, API, uploads, files, build, bundles to backend
- Routes all other paths to frontend
- Trusts `X-Forwarded-*` headers from external proxy
- Maps forwarded headers with sensible defaults (https, port 443)
- Client max body size: 500MB (for large file uploads)

**Reference**: See [.docker/nginx.conf](.docker/nginx.conf)

### Backend Configuration

#### Dockerfile
**Location**: `backend/.docker/production/Dockerfile`

Multi-stage approach building everything needed for production:
- PHP 8.4 with FPM on Alpine Linux
- nginx bundled in same container
- Composer dependencies (production only)
- Webpack assets compiled
- Symfony bundle assets installed

#### startup.sh
**Location**: `backend/.docker/production/startup.sh`

Container entrypoint script that:
1. Replaces configuration placeholders with environment variables
2. Creates var and data directories with proper permissions
3. Sets ownership to www-data user
4. Clears and warms up Symfony cache
5. Starts PHP-FPM in daemon mode
6. Starts nginx in foreground (keeps container alive)

**Reference**: See [backend/.docker/production/startup.sh](backend/.docker/production/startup.sh)

#### nginx.conf (Backend)
**Location**: `backend/.docker/production/nginx.conf`

Internal nginx configuration for the backend container:
- Listens on port 8080
- Serves from `/app/public` (Symfony public directory)
- Routes all requests through `index.php` (Symfony front controller)
- FastCGI configuration for PHP-FPM on 127.0.0.1:9000
- HTTP/2 support
- 500MB upload limit

#### pool.conf
**Location**: `backend/.docker/production/pool.conf`

PHP-FPM worker configuration:
- **Process Manager**: Static (fixed number of workers)
- **Worker Count**: Set via `MAX_REQUESTS` environment variable (default: 8)
- **Calculation**: `(Total RAM - System RAM) / 256MB per process`
  - Example: 2GB RAM → ~8 workers
  - Example: 4GB RAM → ~16 workers

#### production.ini
**Location**: `backend/.docker/production/production.ini`

PHP optimization settings:
- **OPcache**: Enabled with 128MB memory
- **JIT**: Enabled (mode 1255, 64MB buffer)
- **Realpath Cache**: 4MB cache, 10min TTL
- **Memory Limit**: 256MB per request
- **Timestamp Validation**: Disabled (requires cache clear on deploy)
- **Security**: PHP version hidden in headers

**Reference**: See [backend/.docker/production/production.ini](backend/.docker/production/production.ini)

### Frontend Configuration

#### Dockerfile
**Location**: `frontend/.docker/production/Dockerfile`

3-stage build optimizing for size and security:

**Stage 1 (deps)**: Install all dependencies from package-lock.json

**Stage 2 (builder)**: Build Next.js application
- Accepts build-time environment variables
- Builds with Sentry integration
- Outputs standalone server

**Stage 3 (runner)**: Minimal production runtime
- Only includes built artifacts and sharp
- Runs as non-root user (nextjs)
- Starts Node.js server on port 3000

**Reference**: See [frontend/.docker/production/Dockerfile](frontend/.docker/production/Dockerfile)

---

## Environment Variables

### Required Variables

These variables **must** be set in the `.env` file. The application will fail to start if they are missing.

| Variable | Description | Example |
|----------|-------------|---------|
| `APP_SECRET` | Symfony secret key for encryption | Random 32-character string |
| `POSTGRES_PASSWORD` | Database password | Strong password |
| `POSTGRES_DATA_DIR` | PostgreSQL data directory path | `/opt/burgieclan/postgres` |
| `DATA_DIR` | Application data directory | `/opt/burgieclan/data` |
| `JWT_DIR` | JWT keys directory | `/opt/burgieclan/jwt` |
| `FLUXUS_SSO_ISSUER` | VTK authorization server base URL | `https://vtk.be/api/auth/better` |
| `FLUXUS_SSO_CLIENT_ID` | Fluxus OAuth client id | From `/admin/sso` on the VTK website |
| `FLUXUS_SSO_CLIENT_SECRET` | Fluxus OAuth client secret | Shown once when the client is created |
| `S3_ENDPOINT` | Hetzner Object Storage endpoint | `https://nbg1.your-objectstorage.com` |
| `S3_BUCKET` | Object storage bucket name | `burgieclan-vtk` |
| `S3_ACCESS_KEY` | Object storage access key | From Hetzner Object Storage credentials |
| `S3_SECRET_KEY` | Object storage secret key | From Hetzner Object Storage credentials |
| `S3_REGION` | Object storage region | `nbg1` |
| `COLLAB_SECRET` | Shared by backend and collab: signs collab tokens and their server-to-server calls. At least 32 bytes | `openssl rand -hex 32` |

> **Note**: Production stores documents on S3 because `DOCUMENT_STORAGE` defaults to `s3` under `when@prod` in `flysystem.yaml` (dev and test default to `local`). They are read from the server's `.env` by `docker-compose.prod.yml`, **not** from GitHub Actions secrets. Because the compose file uses the fail-fast form (`${S3_ACCESS_KEY:?...}`), a deploy will abort at `docker compose up` if any of them are missing.

### Optional Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `S3_PUBLIC_ENDPOINT` | Publicly reachable S3 endpoint (if different from internal `S3_ENDPOINT`) | Same as `S3_ENDPOINT` |
| `DOCUMENT_STORAGE` | Where documents are stored: `s3` or `local` (`data/documents`) | `s3` |
| `IMAGE_TAG` | Docker image tag to use | `dev` |
| `APP_ENV` | Symfony environment | `prod` |
| `MAX_REQUESTS` | PHP-FPM worker count | `8` |
| `JWT_PASSPHRASE` | JWT passphrase | Empty |
| `SENTRY_DSN` | Sentry error tracking URL | Empty (disabled) |
| `CORS_ALLOW_ORIGIN` | CORS origin pattern | Localhost only |
| `AI_*` | Kenny, for screening documents: see [Document screening on Kenny](#document-screening-on-kenny-oer-worker) | Empty (disabled) |
| `VTK_URL` | The VTK website, read for the VTK events in the study planner | `https://vtk.be` |
| `VTK_SERVICE_SECRET` | Shared with `BURGIECLAN_SERVICE_SECRET` on the VTK website: it signs the calls through which the VTK app reads and changes the study planner (`/api/study_planner`) and reads courses and documents and stars courses (`/api/vtk_app`, VtkAppController). The rest of the API does not accept it. At least 32 bytes; empty switches the app off | Empty |

> The upload size limit and allowed MIME types used to be the `NEXT_PUBLIC_MAX_FILE_SIZE_MB` and
> `NEXT_PUBLIC_ALLOWED_MIME_TYPES` env vars. They are no longer read from the environment — see
> [File Uploads](#file-uploads) for where they live now.

### Frontend Build-Time Variables

These are set during Docker build (in GitHub Actions), **not** at runtime:

| Variable | Description | Set By |
|----------|-------------|--------|
| `NEXT_PUBLIC_FRONTEND_URL` | Frontend URL | GitHub Actions workflow |
| `NEXT_PUBLIC_BACKEND_URL` | Backend API URL | GitHub Actions workflow |
| `SENTRY_AUTH_TOKEN` | Sentry source map upload token | GitHub secret |

### GitHub Secrets & Variables

Configure these in GitHub repository settings:

**Secrets** (Settings → Secrets and variables → Actions → Secrets):
- `SSH_USER`
- `SSH_HOST`
- `SSH_PRIVATE_KEY`
- `SENTRY_AUTH_TOKEN`

**Variables** (Settings → Secrets and variables → Actions → Variables):
- `DEPLOY_DIR`
- `DATA_DIR`
- `JWT_DIR`

**Environment-Specific**: Configure separately for each environment (production, staging, etc.)

---

## Maintenance & Operations

### Viewing Logs

**All services**:
```bash
docker compose -f docker-compose.prod.yml logs
```

**Specific service**:
```bash
docker compose -f docker-compose.prod.yml logs backend
docker compose -f docker-compose.prod.yml logs frontend
docker compose -f docker-compose.prod.yml logs collab
docker compose -f docker-compose.prod.yml logs nginx
docker compose -f docker-compose.prod.yml logs db
```

**Real-time logs** (follow mode):
```bash
docker compose -f docker-compose.prod.yml logs -f
```

**Last N lines**:
```bash
docker compose -f docker-compose.prod.yml logs --tail=100 backend
```

**Logs with timestamps**:
```bash
docker compose -f docker-compose.prod.yml logs -t
```

### Log Rotation

Logs automatically rotate when they reach 50MB:
- **Location**: `/var/lib/docker/containers/<container-id>/`
- **Format**: `<container-id>-json.log` (current), `<container-id>-json.log.1.gz` (rotated)
- **Retention**: 5 files per service (250MB total)
- **Compression**: Gzip compression for rotated logs

**View rotated logs**:
```bash
# Find container ID
docker ps | grep burgieclan

# View compressed log
zcat /var/lib/docker/containers/<container-id>/<container-id>-json.log.1.gz
```

### Database Migrations

**Run migrations**:
```bash
docker compose -f docker-compose.prod.yml exec backend console doctrine:migrations:migrate --no-interaction
```

**Check migration status**:
```bash
docker compose -f docker-compose.prod.yml exec backend console doctrine:migrations:status
```

**Generate new migration** (on development):
```bash
docker compose exec backend php bin/console doctrine:migrations:diff
```

### Health Checks

**Check service status**:
```bash
docker compose -f docker-compose.prod.yml ps
```

**Check specific service health**:
```bash
docker inspect --format='{{.State.Health.Status}}' $(docker compose -f docker-compose.prod.yml ps -q backend)
docker inspect --format='{{.State.Health.Status}}' burgieclan-collab
docker inspect --format='{{.State.Health.Status}}' burgieclan-db
```

**View health check logs**:
```bash
docker inspect --format='{{range .State.Health.Log}}{{.Output}}{{end}}' $(docker compose -f docker-compose.prod.yml ps -q backend)
```

### Scaling Considerations

#### Backend Scaling

The backend uses a **static PHP-FPM process manager** with a fixed number of workers set via `MAX_REQUESTS`.

**Calculate optimal worker count**:
```
Workers = (Available RAM - System RAM) / 256MB per worker
```

Examples:
- 2GB RAM: 8 workers
- 4GB RAM: 16 workers
- 8GB RAM: 32 workers

**Update worker count**:
1. Edit `.env` file: `MAX_REQUESTS=16`
2. Restart backend: `docker compose -f docker-compose.prod.yml restart backend`

**Monitor memory usage**:
```bash
docker stats $(docker compose -f docker-compose.prod.yml ps -q backend)
```

#### Document previews (worker + Gotenberg)

Office documents (doc, docx, ppt, pptx, odt, odp, rtf; spreadsheets on purpose not) are previewed
through a PDF copy, which also backs the "Download als PDF" button. Uploading one queues its
conversion (Symfony Messenger, the `messenger_messages` table); the `worker` container takes the
queue one file at a time and sends each file to `gotenberg`, LibreOffice behind an HTTP API. The
copy is stored next to the originals, under `previews/` in the same bucket
(`App\Service\DocumentPreview\DocumentPreviewStore`), and served the same way: pre-signed links,
the same access check. `document.preview_status` says where a document stands: `pending`,
`ready`, `failed`, or null for every other file.

Nothing to configure: both containers are in `docker-compose.prod.yml`, the worker takes the
backend's environment, and the migration adds the queue table. The worker waits until the
database is migrated before it starts consuming, because the deploy starts the containers first.

**Once, after the first deploy with previews**, queue the office documents that were uploaded
before (newest first; safe to run again):

```bash
docker compose -f docker-compose.prod.yml exec backend console app:documents:generate-previews --dry-run
docker compose -f docker-compose.prod.yml exec backend console app:documents:generate-previews
docker compose -f docker-compose.prod.yml logs -f worker
```

A small file converts in well under a second, a large slide deck in tens of seconds, so a few
thousand documents take an hour or two; the site keeps working meanwhile, since page requests never
wait for a conversion. `--failed` tries the failed ones again later, `--limit=N` queues fewer.

**Resources**: Gotenberg uses ~100 MB idle and is capped at 1 GB (`mem_limit`), with LibreOffice
killed at 900 MB on a runaway file, which then fails alone. The worker is one PHP process restarted
at 192 MB or after an hour. Budget ~1.2 GB on top of the existing containers; check with
`docker stats burgieclan-gotenberg burgieclan-worker` during the backfill. The image adds ~1.2 GB
of disk. PDF copies are about as large as the originals; they are not backed up
(`app:backup` copies `documents/`, `exam-images/`, and `exchange-files/`, skipping `previews/` and `exports/`), as `app:documents:generate-previews` can always make
them again.

**Failures**: a file Gotenberg refuses (corrupt, password-protected, over 50 MB, or over the memory
limit) is marked `failed` at once. A converter that is down or busy is retried twice, a minute and
four minutes later, and then marked `failed`; the message is kept in the `failed` queue
(`console messenger:failed:show`). The page then shows "no preview" and the original stays
downloadable. Warnings are logged as `No PDF preview for document {id}: {reason}`.

**Security**: office files are untrusted. Gotenberg sits alone on the `converter` network, which is
`internal` (no gateway, so no internet) and has no database on it: it can only answer the worker.
Its own outbound requests are refused as well (`--libreoffice-deny-*-ips`), macros never run (the
default), the download-from, webhook and PDF-manipulation features are off, and the container runs
read-only as a non-root user. The generated PDFs are drawn by the same pdf.js viewer as uploaded
PDFs. Keep the image on Renovate: it is LibreOffice that parses the files.

#### Document screening on Kenny (oer-worker)

Uploaded documents can be checked against the KU Leuven OER, copyright and privacy by Kenny, VTK's own
AI server. The result is advice for moderators in the admin: it never deletes a document and never
blocks an approval, and students do not see it. What Kenny checks is in
`backend/resources/oer/rubric.json` (its README says how to update it every year).

**Switching it on** takes both steps:

1. Put these in the server's `.env` and deploy (or `up -d` the backend, `worker` and `oer-worker`):

   | Variable | Description | Default |
   |----------|-------------|---------|
   | `AI_API_URL` | Kenny's OpenAI-compatible API: `https://llm.vtk.be/api` (Open WebUI) or `http://kenny:8000/v1` (vLLM over Tailscale) | Empty (off) |
   | `AI_API_KEY` | API key, needed for `llm.vtk.be` | Empty |
   | `AI_MODEL` | Model for text; `kenny-active` is whichever is loaded | `kenny-active` |
   | `AI_VISION_MODEL` | Model for scans and photos; it has to accept images | `AI_MODEL` |
   | `AI_MAX_VISION_PAGES` | Most scanned pages looked at per document; more makes the result "Partial" | `40` |
   | `AI_CHUNK_MAX_CHARS` | How much text goes into one request | `16000` |
   | `AI_EMBEDDING_API_URL`, `AI_EMBEDDING_MODEL` | For embeddings, see below | Empty (none made) |

2. Turn on "Kenny OER document screening" under the feature switches in the admin. Without it, only
   the "Screen with Kenny" button and the command below queue documents.

**Try it on a few documents first**, and read the results in the admin:

```bash
docker compose -f docker-compose.prod.yml exec backend console app:documents:screen-oer --pending-only --limit=20
docker compose -f docker-compose.prod.yml logs -f oer-worker
```

Without options the command queues documents that were never screened. `--failed`, `--pending` and
`--outdated-rubric` select those documents instead, `--dry-run` only counts. New uploads
(`oer_screening`) always go before documents queued by the command (`oer_backfill`).

| Status | Meaning |
|--------|---------|
| Clean | Nothing found, and Kenny gave a usable answer about every page |
| Partial | Nothing found, but some pages were not inspected |
| Flagged | Something found; a quote that is not in the document's text is marked as such |
| Dismissed | Flagged, and a moderator decided that it is allowed |
| Error | No usable result, so check by hand; the document's page says why |
| Skipped | A file type or size Kenny cannot check |

In the admin this is one tab, "Flagged files": what is online and that Kenny flagged, or whose title is
that of a textbook or solution manual (this part works without Kenny). "Allow" keeps a file and takes it
off the list. "Take offline" puts it back under review: students no longer see it, nothing is deleted, and
approving it brings it back (and notifies the course's followers, like any approval).

**Failures**: when Kenny is away, a document is tried again after 2, 6 and 18 minutes and then marked
"Error". `--failed` queues those again. An unusable answer is asked for once more right away.

**Embeddings** are stored with the analysis, but nothing on the site reads them yet. Leave
`AI_EMBEDDING_MODEL` empty until something does; `--missing-embedding` makes them afterwards, without
screening anything again.

#### Database Scaling

For high-traffic scenarios, consider:
- Read replicas for read-heavy workloads
- Connection pooling (PgBouncer)
- Vertical scaling (more CPU/RAM)

### Backups

`app:backup` is the supported path. It backs up the two things that matter and
skips the things that only look like they matter.

```bash
cd /opt/burgieclan
docker compose -f docker-compose.prod.yml exec -T backend console app:backup

# report what it would do, write nothing
docker compose -f docker-compose.prod.yml exec -T backend console app:backup --dry-run

# useful flags
#   --skip-documents   database only (fast)
#   --skip-database    documents only
#   --keep=30          how many dumps to retain (default 30)
```

**What it covers**

| Included | Why |
| --- | --- |
| The Postgres database | Every program, module, course, document row, exam reconstruction, comment, vote, tag and user. `pg_dump` custom format, verified before upload. |
| Uploaded files in S3 (`documents/`, `exam-images/`, `exchange-files/`) | Copied server-side into a *separate* bucket. The bytes never pass through the app, so it stays viable at tens of GB. Incremental — objects already present are skipped. |

**What it deliberately excludes**

- Generated zips (`exports/` in the bucket, or `data/exports` with local storage) and office PDF previews (`previews/`) —
  derived caches that can be rebuilt from the database and originals. Only `documents/`, `exam-images/`, and `exchange-files/` are copied.
- `data/temp-uploads` — uploads still in flight. Half a file is not worth keeping.
- `jwt/` and `.env` — see below. Excluded on purpose, not by oversight.

**Configuration.** In `.env` on the production host:

```dotenv
S3_BACKUP_BUCKET=burgieclan-vtk-backup
S3_BACKUP_ENDPOINT=https://hel1.your-objectstorage.com
S3_BACKUP_REGION=hel1
```

Only `S3_BACKUP_BUCKET` is mandatory. Endpoint, region and credentials fall back
to the `S3_*` values, so a same-location backup needs nothing else. Hetzner keys
are valid for every bucket in the project regardless of location, so the existing
`S3_ACCESS_KEY` / `S3_SECRET_KEY` reach Helsinki without change.
`S3_BACKUP_ACCESS_KEY` / `S3_BACKUP_SECRET_KEY` exist if you ever want separate
credentials.

The command refuses to run when the backup bucket *and* endpoint match the
source, since a backup sharing a bucket with the original shares its fate.

**Copy mode is chosen automatically** and printed at the top of every run:

| Endpoints | Mode | Meaning |
| --- | --- | --- |
| Same | `server-side` | `CopyObject`; bytes never enter the app. |
| Different | `streamed` | Object is pulled down and pushed back up, promoting to multipart for large files. Each Hetzner location is a separate cluster, so `nbg1` cannot `CopyObject` from `hel1`. |

Documents live in **`burgieclan-vtk` (nbg1)** and back up to
**`burgieclan-vtk-backup` (hel1)**, so runs are streamed. That is slower on the
first pass — it moves the whole corpus over the network once — but the sync is
incremental, so subsequent runs move only new documents. The cost buys real
geographic separation: a failure confined to Nuremberg does not touch the backup.

`pg_dump` comes from `postgresql18-client`, installed in the backend image. Its
major version must match the server: `pg_dump` refuses to dump a server newer
than itself, which is why `php_base` is pinned to `alpine3.23` — Alpine 3.22 only
ships up to `postgresql17-client`.

#### Restoring

`app:restore` is the supported path to restore from the backup bucket:

```bash
cd /opt/burgieclan

# List available backups in the backup bucket
docker compose -f docker-compose.prod.yml exec -T backend console app:restore --list

# Restore the latest database dump (will prompt for confirmation)
docker compose -f docker-compose.prod.yml exec backend console app:restore

# Restore a specific snapshot non-interactively
docker compose -f docker-compose.prod.yml exec -T backend console app:restore --stamp=2026-08-22T19-35-24 --force

# Verify and inspect without writing to the database
docker compose -f docker-compose.prod.yml exec -T backend console app:restore --dry-run

# Also restore missing/deleted document files from the backup bucket to the live bucket
docker compose -f docker-compose.prod.yml exec -T backend console app:restore --with-documents
```

> An untested backup is not a backup. Restore one into a scratch database before
> you need to rely on it.

#### Secrets: escrow once, by hand

`jwt/private.pem` and the values in `.env` are **not** in the automated backup.
They change almost never and are tiny, so including them on every run would
multiply the number of copies of your secrets for no benefit — each backup would
become a credential leak waiting to happen.

Store them once in the password manager instead:

```bash
tar -czf jwt-keys-backup.tar.gz /opt/burgieclan/jwt   # then upload, then delete the tarball
```

Losing the JWT keys is recoverable — you can regenerate them, at the cost of
logging every user out and invalidating stored refresh tokens.

#### Break-glass

`scripts/backup/backup-production.sh` does the same job with plain `pg_dump` and
`rsync`, without needing the application to boot. Keep it for the case where
`app:backup` itself is what is broken.

### Updating the Application

Updates are deployed automatically via GitHub Actions when a release is published. To manually update:

**Production Update** (using `production` tag):
```bash
# Set image tag for production
export IMAGE_TAG=production

# Pull latest images
docker compose -f docker-compose.prod.yml pull

# Recreate containers
docker compose -f docker-compose.prod.yml up -d --force-recreate

# Run migrations
docker compose -f docker-compose.prod.yml exec backend console doctrine:migrations:migrate --no-interaction
```

**Development Update** (using `dev` tag):
```bash
# Set image tag for development
export IMAGE_TAG=dev

# Pull latest images
docker compose -f docker-compose.prod.yml pull

# Recreate containers
docker compose -f docker-compose.prod.yml up -d --force-recreate

# Run migrations
docker compose -f docker-compose.prod.yml exec backend console doctrine:migrations:migrate --no-interaction
```

### Troubleshooting Common Issues

#### Backend won't start

1. Check logs: `docker compose -f docker-compose.prod.yml logs backend`
2. Verify environment variables in `.env`
3. Check database connectivity: `docker compose -f docker-compose.prod.yml exec backend nc -zv db 5432`
4. Verify data directory permissions: `ls -la /opt/burgieclan/data`

#### Frontend won't start

1. Check logs: `docker compose -f docker-compose.prod.yml logs frontend`
2. Verify backend is healthy: `docker compose -f docker-compose.prod.yml ps`
3. Check backend API: `curl http://localhost:8000/api/healthcheck`

#### Database connection errors

1. Check database health: `docker compose -f docker-compose.prod.yml ps db`
2. Verify password in `.env` matches database
3. Check PostgreSQL logs: `docker compose -f docker-compose.prod.yml logs db`

#### High memory usage

1. Monitor container stats: `docker stats`
2. Reduce PHP-FPM workers: Lower `MAX_REQUESTS` in `.env`
3. Check for memory leaks in logs
4. Consider vertical scaling (more RAM)

---

## Security

### Container Security

#### Non-Root Users

Application containers run as non-root users for security:

- **Backend**: Runs as `www-data`
- **Frontend**: Runs as `nextjs`
- **Collab**: Runs as `node`

This prevents privilege escalation attacks and limits damage from container compromises.

#### Internal-Only Services

Only nginx exposes an external port (8000). Backend, frontend, collab, and database are only accessible within the Docker network:

- **backend**: Internal port 8080 (not exposed)
- **frontend**: Internal port 3000 (not exposed)
- **collab**: Internal port 1234 (not exposed)
- **db**: Internal port 5432 (not exposed)

This reduces attack surface and prevents direct access to services.

### Network Security

#### External Reverse Proxy

The application expects an external reverse proxy (Caddy, Traefik, nginx) to:
- Handle HTTPS/TLS termination
- Forward requests to port 8000
- Set `X-Forwarded-Proto`, `X-Forwarded-Port`, `X-Forwarded-Host` headers

The internal nginx trusts these headers and defaults to HTTPS/443 if not set.

**Example Caddy configuration**:
```
burgieclan.vtk.be {
    reverse_proxy localhost:8000
}
```

**Example nginx configuration**:
```nginx
server {
    listen 443 ssl http2;
    server_name burgieclan.vtk.be;
    
    ssl_certificate /path/to/cert.pem;
    ssl_certificate_key /path/to/key.pem;
    
    location /collab {
        proxy_pass http://localhost:8000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Port $server_port;
        proxy_set_header X-Forwarded-Host $host;
        proxy_read_timeout 1h;
        proxy_send_timeout 1h;
    }

    location / {
        proxy_pass http://localhost:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Port $server_port;
        proxy_set_header X-Forwarded-Host $host;
    }
}
```

#### Exam Reconstructions Rollout

Exam reconstructions are gated behind the `exam_reconstructions` feature flag (off by default). Before turning it on in `/admin` under **Settings → Features**:
1. Verify `COLLAB_SECRET` (at least 32 bytes) is set in `.env` and `burgieclan-collab` is healthy (`docker inspect --format='{{.State.Health.Status}}' burgieclan-collab`).
2. Verify WebSocket upgrades reach `/collab` through the external reverse proxy (Caddy forwards WebSockets automatically; nginx requires the `location /collab` block above).
3. Verify `app:backup` runs cleanly so `exam-images/` is included in S3 backups.
4. Enable `exam_reconstructions` in `/admin` (**Settings → Features**). Turning it off disconnects active editors on open reconstructions immediately.

### Application Security

#### JWT Keys

JWT keys are generated on first deployment and stored in the mounted JWT directory.

**Generate keys**:
```bash
# Note the `php bin/console`: this is the one command that must run as root,
# because the mounted config/jwt directory is not writable by www-data. It
# therefore leaves a root-owned cache behind — restart the backend afterwards.
docker compose -f docker-compose.prod.yml exec backend php bin/console lexik:jwt:generate-keypair
docker compose -f docker-compose.prod.yml restart backend
```

**Important**:
- Keys are generated automatically during deployment
- Back up keys immediately after generation
- Keys are required for API authentication
- If keys are lost, all users must re-authenticate

#### Secrets Management

**Never commit secrets to Git**. Use:
- `.env` file on server (not in repository)
- GitHub Secrets for CI/CD variables
- Environment-specific configurations

**Verify secrets are not in repository**:
```bash
git grep -i "password\|secret\|key" .env
```

Should return no results.

#### CORS Configuration

Configure `CORS_ALLOW_ORIGIN` in `.env` to restrict API access:

```bash
# Production: specific domain
CORS_ALLOW_ORIGIN=^https://burgieclan\.vtk\.be$

# Development: localhost
CORS_ALLOW_ORIGIN=^https?://(localhost|127\.0\.0\.1)(:[0-9]+)?$

# Multiple domains
CORS_ALLOW_ORIGIN=^https://(burgieclan\.vtk\.be|staging\.burgieclan\.vtk\.be)$
```

#### File Uploads

File uploads are restricted by:
- **Size**: 200MB. This is not configurable at runtime; it is set in four places that must be changed together:

  | Layer | Where | Value |
  |---|---|---|
  | Client-side check | `FILE_SIZE_MB` in `frontend/src/utils/constants/upload.ts` | 200M |
  | Next.js server action body | `serverActions.bodySizeLimit` in `frontend/next.config.ts` | 205M (derived from `FILE_SIZE_MB`) |
  | Next.js proxy body buffer | `experimental.proxyClientMaxBodySize` in `frontend/next.config.ts` | 205M (derived from `FILE_SIZE_MB`) |
  | PHP (prod) | `upload_max_filesize` / `post_max_size` in `backend/.docker/production/production.ini` | 200M / 205M |
  | PHP (dev) | same directives in `backend/php.dev.ini` | 200M / 205M |
  | Admin bulk upload | `maxSize` in `src/Controller/Admin/DocumentBulkUploadController.php` | 200M |

  nginx's `client_max_body_size` (500M) sits above all of these on purpose, so PHP produces the error rather than nginx.

  `proxyClientMaxBodySize` is the easiest one to miss: it defaults to 10MB, applies because `src/proxy.ts`
  matches the page routes, and *truncates* an oversized body instead of rejecting it. The upload then fails as
  `Error: Unexpected end of form` — a 500 with no mention of size, and no request reaching the backend at all.

  PHP's defaults are 2M/8M. If the ini directives are ever missing, uploads over 2MB fail as `"file" is required`
  (the file is dropped from `$_FILES` before Symfony sees it), not as a 413 — so verify with
  `docker compose exec backend php -i | grep upload_max_filesize` when debugging upload failures.
- **MIME types**: `ALLOWED_MIME_TYPES` in `frontend/src/utils/constants/upload.ts`, mirrored by the `mimeTypes` constraint in `src/Controller/Admin/DocumentBulkUploadController.php`
- **Storage**: In **production**, uploads are stored in Hetzner Object Storage (S3-compatible) under the `documents/` prefix, via Flysystem + VichUploader (`flysystem.yaml`, `vich_uploader.yaml`, `when@prod`). In **dev/test**, uploads go to the local `data/documents` directory. Filenames are generated by `SmartUniqueNamer`, so the object key in the bucket is not the original upload name — the real name is stored in the `document.file_name` column.
- **Direct S3 Downloads & Pre-signed URLs**: File transfers never pass through PHP-FPM when documents are on S3, which keeps workers free during downloads. There are two ways in:
  - `GET /api/documents/{id}/file-url[?inline=1]` (used by the PDF viewer and the download button) checks access and returns `{"url": ...}`: a pre-signed S3 URL valid for 10 minutes, with response header overrides for the human-friendly filename and MIME type. The frontend loads it *without* cookies, so the bucket never has to accept credentials. With `DOCUMENT_STORAGE=local` the same endpoint returns a signed, expiring `/files/signed/{filename}` URL on the backend instead.
  - `GET /files/download/{filename}` (used by image previews and "open in new tab") authenticates with the login cookie and answers with a 302 redirect to the pre-signed URL.
  - Both only serve a document still under review to its uploader and to moderators (`DocumentFileVoter`); everyone else gets a 404.
  - `POST /api/zip` answers with a signed link in the same way once the zip is there. Building one copies every file out of the bucket, which for a whole program takes minutes, longer than the proxies wait; so the request only queues it (the `zips` Messenger queue) and answers `202` with its progress, and the page asks again every few seconds until it gets the link. The `zip-worker` container builds it on disk (never in memory, in its `/tmp`, so the host needs free disk for the largest zip) and stores it under `exports/` in the same bucket. Which zips are queued or being built is in the `zip_export_job` table; a failed build answers `503` (`reason: ZIP_FAILED`) for ten minutes, then the next request tries again. A program whose zip was downloaded in the last 30 days is rebuilt at 04:00 the night after one of its documents changes (`ZipPrewarmListener`), so it is usually ready at once. A course is rebuilt a minute after someone uploads, approves, edits or deletes a document in it through the site (the `zip_prewarm` queue, which the `zip-worker` reads only when nobody waits in `zips`); the course's earlier zip made that way is deleted at the first rebuild two hours or more after it was replaced. Logs: `docker compose -f docker-compose.prod.yml logs -f zip-worker`. Zips are cached by content (any change to a document, a course's name or code, or a module or program name gives a new zip), contain only approved documents (plus selected ones the user may open), and expire after 30 days (`App\Constants\ZipExport`). On the bucket, `app:s3:setup-bucket` installs a lifecycle rule that deletes `exports/` objects after 30 days, so nothing needs scheduling. With local storage, or on a store without lifecycle rules (the command warns), schedule `app:delete-old-zips` daily instead. A zip older than 29 days is rebuilt rather than reused, so a link is never handed out for a zip about to be deleted.
- **S3 Bucket CORS Policy**: The bucket must allow the frontend's origin, because the PDF viewer fetches the pre-signed URL from JavaScript (without cookies). Every deploy (`deploy.yaml`, `deploy_dev.yml`) runs the console command after the migrations, which adds that environment's `FRONTEND_URL`; it also creates the bucket if it is missing and works against any S3-compatible store. To add origins by hand:

  ```bash
  docker compose exec backend php bin/console app:s3:setup-bucket \
      --origin=https://burgieclan.vtk.be --origin=https://dev.burgieclan.vtk.be
  ```

  Origins are only ever added to the command's own rule (`burgieclan-frontend`), and other CORS rules on the bucket are kept, so re-running it never locks an environment out. To drop an origin, edit the rule in the provider's console. With the two origins above, the rule is:

  ```json
  {
    "ID": "burgieclan-frontend",
    "AllowedOrigins": ["https://burgieclan.vtk.be", "https://dev.burgieclan.vtk.be"],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["Content-Disposition", "Content-Length", "Content-Type", "Accept-Ranges", "Content-Range"],
    "MaxAgeSeconds": 3600
  }
  ```

**Allowed types by default**:
- Documents: PDF, Word, PowerPoint, Excel, LibreOffice
- Images: JPEG, PNG, SVG, GIF
- Archives: ZIP
- Text: CSV, plain text, Markdown, MATLAB, Python
- Video: MP4

### Monitoring & Error Tracking

#### Sentry Integration

Optional Sentry integration for error tracking:

1. Set `SENTRY_DSN` in `.env` (both backend and frontend)
2. Set `SENTRY_AUTH_TOKEN` in GitHub Secrets (for source maps)
3. Errors are automatically reported to Sentry
4. Source maps are uploaded during build for readable stack traces

**View errors**: Check your Sentry dashboard at https://sentry.io

#### Security Updates

- **Base images**: Regularly updated (Alpine Linux, Node.js, PostgreSQL)
- **Dependencies**: Keep Composer and npm packages updated
- **PHP version**: Currently PHP 8.4 (latest stable)
- **Database**: PostgreSQL 18 (latest stable)

**Update dependencies**:
```bash
# Backend (Composer)
composer update

# Frontend (npm)
npm update

# Check for security vulnerabilities
composer audit
npm audit
```

---

## Setting Up a New Server

You need Docker with the compose plugin, SSH access, a domain name, and a reverse proxy that handles
HTTPS and forwards to port 8000.

**With GitHub Actions** (how VTK runs it): do steps 1 and 2 below, and set the secrets and variables from
[GitHub Secrets & Variables](#github-secrets--variables) on the GitHub environment. Every deploy then does the
rest. The S3 credentials must be allowed to set the bucket's CORS and lifecycle rules, because each deploy
runs `app:s3:setup-bucket` and fails if that fails.

**By hand**, all steps:

1. **Create required directories** on your production server:
   ```bash
   mkdir -p /opt/burgieclan/data
   mkdir -p /opt/burgieclan/jwt
   mkdir -p /opt/burgieclan/postgres
   ```

2. **Create a `.env` file** in your deployment directory (e.g., `/opt/burgieclan/.env`), see `.docker/.env.dist`:

   ```bash
   # Docker Images
   IMAGE_TAG=production  # 'production' or 'dev'
   
   # Application
   APP_SECRET=your-generated-secret-here
   
   # Database
   POSTGRES_PASSWORD=your-strong-password-here
   POSTGRES_DATA_DIR=/opt/burgieclan/postgres
   
   # Directories
   DATA_DIR=/opt/burgieclan/data
   JWT_DIR=/opt/burgieclan/jwt
   
   # OAuth (Fluxus SSO)
   FLUXUS_SSO_ISSUER=https://vtk.be/api/auth/better
   FLUXUS_SSO_CLIENT_ID=your-vtk-client-id
   FLUXUS_SSO_CLIENT_SECRET=your-vtk-client-secret
   
   # JWT
   JWT_PASSPHRASE=your-jwt-passphrase
   
   # Sentry error tracking
   SENTRY_DSN=your-sentry-dsn

   # Document storage (S3)
   S3_ENDPOINT=https://nbg1.your-objectstorage.com
   S3_BUCKET=your-bucket
   S3_REGION=nbg1
   S3_ACCESS_KEY=your-access-key
   S3_SECRET_KEY=your-secret-key

   # Live editing: openssl rand -hex 32
   COLLAB_SECRET=your-collab-secret
   ```

3. **Download the production compose file**:
   ```bash
   cd /opt/burgieclan
   curl -o docker-compose.prod.yml https://raw.githubusercontent.com/vtkleuven/burgieclan/main/.docker/docker-compose.prod.yml
   curl -o nginx.conf https://raw.githubusercontent.com/vtkleuven/burgieclan/main/.docker/nginx.conf
   ```

4. **Log in to GitHub Container Registry**:
   ```bash
   echo "YOUR_GITHUB_TOKEN" | docker login ghcr.io -u YOUR_GITHUB_USERNAME --password-stdin
   ```

5. **Pull and start the application**:
   ```bash
   # Production
   IMAGE_TAG=production docker compose -f docker-compose.prod.yml pull
   IMAGE_TAG=production docker compose -f docker-compose.prod.yml up -d
   
   # Development
   IMAGE_TAG=dev docker compose -f docker-compose.prod.yml pull
   IMAGE_TAG=dev docker compose -f docker-compose.prod.yml up -d
   ```

6. **Run database migrations**:
   ```bash
   docker compose -f docker-compose.prod.yml exec backend php bin/console doctrine:migrations:migrate --no-interaction
   ```

7. **Generate JWT keys**:
   ```bash
   docker compose -f docker-compose.prod.yml exec backend php bin/console lexik:jwt:generate-keypair
   ```

8. **Prepare the document bucket** (the GitHub Actions deploy does this on every run, with the environment's `FRONTEND_URL` as origin):
   ```bash
   docker compose -f docker-compose.prod.yml exec backend php bin/console app:s3:setup-bucket \
       --origin=https://burgieclan.vtk.be --origin=https://dev.burgieclan.vtk.be
   ```
   This creates the bucket if it is missing, adds the origins to the CORS rule that lets the PDF viewer load files straight from it, and adds a lifecycle rule that deletes generated zips after 30 days. Without them, previews fail with "Dit document kon niet geladen worden." It is safe to run again: origins are only added, and rules it does not own are kept.

---

## Additional Resources

- [Docker Documentation](https://docs.docker.com/)
- [Docker Compose Documentation](https://docs.docker.com/compose/)
- [Symfony Documentation](https://symfony.com/doc/current/index.html)
- [Next.js Documentation](https://nextjs.org/docs)
- [PostgreSQL Documentation](https://www.postgresql.org/docs/)
- [GitHub Actions Documentation](https://docs.github.com/en/actions)

---

**Last Updated**: December 2026

