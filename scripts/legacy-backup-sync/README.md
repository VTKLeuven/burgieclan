# Legacy Seafile Backup Usage Sync

Pushes authenticated visitor snapshots from the legacy Seafile backup VM
(`burgieclan-backup.vtk.be` / `10.10.10.27`) to the new Burgieclan backend
(`POST /api/analytics/legacy-backup-sync`), where they power the EasyAdmin
**Usage & Analytics** dashboard (direct vs. sidebar visitors, older vs. younger
cohorts, and weekly migration trends).

Because the backup VM pushes outbound over HTTPS, no firewall ports or database
exposure are needed on `yana` / OPNsense.

## Setup

### 1. Generate a shared secret

```bash
openssl rand -hex 32
```

Add it to the new Burgieclan production `.env` (on `liv`) as:

```env
LEGACY_BACKUP_SYNC_SECRET=<the-64-char-hex-secret>
```

and restart the `backend` container.

### 2. Copy the script to `10.10.10.27` and test with `--dry-run`

```bash
sudo install -m 0755 sync_seafile_usage.py /usr/local/bin/sync_seafile_usage.py

SEAFILE_MYSQL_PASSWORD='<root-or-seafile-db-password>' \
  /usr/local/bin/sync_seafile_usage.py --dry-run
```

### 3. Run an initial backfill (all logins since new Burgieclan launched)

```bash
LEGACY_BACKUP_SYNC_SECRET='<secret>' \
SEAFILE_MYSQL_PASSWORD='<db-password>' \
  /usr/local/bin/sync_seafile_usage.py --since "2026-08-28 00:00:00"
```

### 4. Schedule hourly incremental syncs (cron or systemd timer)

Store the secrets in `/etc/burgieclan-backup-sync.env` (`chmod 600`):

```env
LEGACY_BACKUP_SYNC_SECRET=<secret>
SEAFILE_MYSQL_PASSWORD=<db-password>
SEAFILE_MYSQL_CONTAINER=seafile-mysql
SEAFILE_MYSQL_USER=root
```

Example cron entry (`/etc/cron.d/burgieclan-backup-sync`):

```cron
15 * * * * root set -a && . /etc/burgieclan-backup-sync.env && set +a && /usr/local/bin/sync_seafile_usage.py --since-days 7 >> /var/log/burgieclan-backup-sync.log 2>&1
```
