#!/usr/bin/env python3
"""
Push Seafile usage snapshots from the legacy backup VM (`burgieclan-backup.vtk.be`)
to the new Burgieclan backend (`POST /api/analytics/legacy-backup-sync`).

Zero third-party dependencies (standard library only). Reads `base_userlastlogin`
(and `sysadmin_extra_userloginlog` when populated) from the `seafile-mysql`
Docker container, signs the JSON payload with HMAC-SHA256, and pushes it over HTTPS.
"""

from __future__ import annotations

import argparse
import hashlib
import hmac
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone


def run_mysql(container: str, user: str, password: str, database: str | None, sql: str) -> str:
    """Run a read-only SQL query inside the Seafile MySQL/MariaDB container."""
    # Support both `mariadb` (newer images) and `mysql` (older images).
    cmd_template = (
        "if command -v mariadb >/dev/null 2>&1; then BIN=mariadb; else BIN=mysql; fi; "
        'exec "$BIN" --batch --raw --skip-column-names -u "$DB_USER" '
        + ('"$DB_NAME"' if database else "")
    )
    docker_cmd = [
        "docker",
        "exec",
        "-i",
        "-e",
        f"MYSQL_PWD={password}",
        "-e",
        f"DB_USER={user}",
    ]
    if database:
        docker_cmd += ["-e", f"DB_NAME={database}"]
    docker_cmd += [container, "sh", "-c", cmd_template]

    proc = subprocess.run(
        docker_cmd,
        input=sql,
        text=True,
        capture_output=True,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"MySQL query failed (exit {proc.returncode}): {proc.stderr.strip()}")
    return proc.stdout


def detect_seahub_db(container: str, user: str, password: str, explicit_db: str | None) -> str:
    if explicit_db:
        return explicit_db
    out = run_mysql(container, user, password, None, "SHOW DATABASES;")
    dbs = {line.strip() for line in out.splitlines() if line.strip()}
    for candidate in ("seahub_db", "seahub-db"):
        if candidate in dbs:
            return candidate
    raise RuntimeError(f"Could not find seahub_db or seahub-db in databases: {sorted(dbs)}")


def fetch_visitors(
    container: str,
    user: str,
    password: str,
    database: str,
    since_sql: str | None,
) -> list[dict[str, object]]:
    where_last = f"WHERE last_login >= '{since_sql}'" if since_sql else ""
    where_log = f"WHERE login_date >= '{since_sql}'" if since_sql else ""

    visitors: dict[str, dict[str, object]] = {}

    # 1. base_userlastlogin is always populated by Seafile on every login.
    last_out = run_mysql(
        container,
        user,
        password,
        database,
        f"SELECT username, DATE_FORMAT(last_login, '%Y-%m-%dT%H:%i:%s+00:00') "
        f"FROM base_userlastlogin {where_last};",
    )
    for line in last_out.splitlines():
        parts = line.split("\t")
        if len(parts) != 2:
            continue
        identifier = parts[0].strip().lower()
        last_seen = parts[1].strip()
        if not identifier or not last_seen or last_seen == "NULL":
            continue
        visitors[identifier] = {
            "identifier": identifier,
            "first_seen_at": last_seen,
            "last_seen_at": last_seen,
        }

    # 2. Enrich with sysadmin_extra_userloginlog if present and populated.
    tables_out = run_mysql(
        container,
        user,
        password,
        database,
        "SHOW TABLES LIKE 'sysadmin_extra_userloginlog';",
    )
    if tables_out.strip():
        log_out = run_mysql(
            container,
            user,
            password,
            database,
            "SELECT username, "
            "DATE_FORMAT(MIN(login_date), '%Y-%m-%dT%H:%i:%s+00:00'), "
            "DATE_FORMAT(MAX(login_date), '%Y-%m-%dT%H:%i:%s+00:00'), "
            "COUNT(*) "
            f"FROM sysadmin_extra_userloginlog {where_log} "
            "GROUP BY username;",
        )
        for line in log_out.splitlines():
            parts = line.split("\t")
            if len(parts) != 4:
                continue
            identifier = parts[0].strip().lower()
            first_seen, last_seen, count_str = parts[1].strip(), parts[2].strip(), parts[3].strip()
            if not identifier or not last_seen or last_seen == "NULL":
                continue
            login_count = max(1, int(count_str))
            existing = visitors.get(identifier)
            if existing is None:
                visitors[identifier] = {
                    "identifier": identifier,
                    "first_seen_at": first_seen,
                    "last_seen_at": last_seen,
                    "login_count": login_count,
                }
            else:
                existing["first_seen_at"] = min(str(existing["first_seen_at"]), first_seen)
                existing["last_seen_at"] = max(str(existing["last_seen_at"]), last_seen)
                existing["login_count"] = login_count

    return list(visitors.values())


def sign_request(secret: str, method: str, path: str, timestamp: int, body: bytes) -> str:
    message = f"{method.upper()}\n{path}\n{timestamp}\n".encode("utf-8") + body
    digest = hmac.new(secret.encode("utf-8"), message, hashlib.sha256).hexdigest()
    return f"sha256={digest}"


def push_batch(target_url: str, secret: str, visitors: list[dict[str, object]], batch_size: int) -> None:
    parsed = urllib.parse.urlparse(target_url)
    path = parsed.path or "/"

    for offset in range(0, len(visitors), batch_size):
        chunk = visitors[offset : offset + batch_size]
        body = json.dumps({"visitors": chunk}, separators=(",", ":")).encode("utf-8")
        timestamp = int(time.time())
        signature = sign_request(secret, "POST", path, timestamp, body)

        req = urllib.request.Request(
            target_url,
            data=body,
            method="POST",
            headers={
                "Content-Type": "application/json",
                "X-Legacy-Sync-Timestamp": str(timestamp),
                "X-Legacy-Sync-Signature": signature,
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                resp_body = resp.read().decode("utf-8", errors="replace")
                print(f"Batch {offset // batch_size + 1}: HTTP {resp.status} {resp_body}")
        except urllib.error.HTTPError as err:
            err_body = err.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"Push failed with HTTP {err.code}: {err_body}") from err


def main() -> int:
    parser = argparse.ArgumentParser(description="Push Seafile usage stats to Burgieclan.")
    parser.add_argument(
        "--url",
        default=os.environ.get("BURGIECLAN_SYNC_URL", "https://burgieclan.vtk.be/api/analytics/legacy-backup-sync"),
        help="Target ingest endpoint URL.",
    )
    parser.add_argument(
        "--secret",
        default=os.environ.get("LEGACY_BACKUP_SYNC_SECRET", ""),
        help="Shared HMAC secret (env: LEGACY_BACKUP_SYNC_SECRET).",
    )
    parser.add_argument(
        "--container",
        default=os.environ.get("SEAFILE_MYSQL_CONTAINER", "seafile-mysql"),
        help="Docker container name running Seafile's MySQL/MariaDB.",
    )
    parser.add_argument(
        "--db-user",
        default=os.environ.get("SEAFILE_MYSQL_USER", "root"),
        help="MySQL user inside the container.",
    )
    parser.add_argument(
        "--db-password",
        default=os.environ.get("SEAFILE_MYSQL_PASSWORD", ""),
        help="MySQL password (env: SEAFILE_MYSQL_PASSWORD).",
    )
    parser.add_argument(
        "--database",
        default=os.environ.get("SEAFILE_SEAHUB_DB") or None,
        help="Seahub database name (auto-detects seahub_db / seahub-db if omitted).",
    )
    parser.add_argument(
        "--since",
        default=os.environ.get("SEAFILE_SYNC_SINCE", "2026-08-28 00:00:00"),
        help="Only include logins on/after this UTC timestamp (YYYY-MM-DD[ HH:MM:SS]). Pass empty string for all.",
    )
    parser.add_argument(
        "--since-days",
        type=int,
        default=None,
        help="Alternative to --since: only include logins from the last N days.",
    )
    parser.add_argument(
        "--batch-size",
        type=int,
        default=5000,
        help="Max visitors per HTTP request.",
    )
    parser.add_argument("--dry-run", action="store_true", help="Query MySQL and print summary without pushing.")
    args = parser.parse_args()

    since_sql: str | None = args.since.strip() or None
    if args.since_days is not None:
        cutoff = datetime.now(timezone.utc) - timedelta(days=args.since_days)
        since_sql = cutoff.strftime("%Y-%m-%d %H:%M:%S")

    if since_sql is not None:
        # Strict validation so the SQL literal cannot be injected via env/CLI.
        for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d"):
            try:
                parsed_dt = datetime.strptime(since_sql, fmt)
                since_sql = parsed_dt.strftime("%Y-%m-%d %H:%M:%S")
                break
            except ValueError:
                continue
        else:
            print(f"Invalid --since timestamp: {since_sql!r}", file=sys.stderr)
            return 2

    if not args.dry_run and len(args.secret) < 32:
        print("LEGACY_BACKUP_SYNC_SECRET must be at least 32 characters.", file=sys.stderr)
        return 2

    db_name = detect_seahub_db(args.container, args.db_user, args.db_password, args.database)
    visitors = fetch_visitors(args.container, args.db_user, args.db_password, db_name, since_sql)
    print(f"Found {len(visitors)} Seafile visitors in {db_name} (since={since_sql or 'all'}).")

    if args.dry_run:
        for sample in visitors[:5]:
            print("  sample:", json.dumps(sample))
        return 0

    if not visitors:
        return 0

    push_batch(args.url, args.secret, visitors, args.batch_size)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
