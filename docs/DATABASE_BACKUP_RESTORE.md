# STEA VPN Database Backup & Restore

## Overview

Production data must be backed up **before every migration or schema change**.
Two tools are provided:

1. [`scripts/backup-database.sh`](../scripts/backup-database.sh) — Shell wrapper that prefers `mysqldump` (native, reliable) when available, otherwise automatically falls back to a Node.js-based SQL dump (development only).
2. [`scripts/backup-database-fallback.js`](../scripts/backup-database-fallback.js) — Read-only Node data exporter. Excludes raw `password_hash`/secret values from data rows; column definitions remain intact.

Credentials are always read from `.env` (never committed, never printed).

---

## Environment variables used

```
DB_HOST
DB_PORT          (default 3306)
DB_USER
DB_PASSWORD
DB_NAME
DB_SSL           (optional; "true" when the production provider requires it)
```

## Backup

```bash
./scripts/backup-database.sh
```

Output is written to:

```
backups/database/steavpn-db-YYYYMMDD-HHMMSS.sql
```

The script automatically:
- Creates the backup folder if missing.
- Chooses `mysqldump` if available, otherwise the Node fallback.
- Verifies the file is non-empty and contains valid SQL structure (CREATE TABLE or mysqldump headers).
- Exits with a non-zero status on any failure.

The `backups/` folder is ignored by Git per `.gitignore`. Never commit backups.

### Production recommendation

For Cloud SQL / managed MariaDB, prefer the provider-managed backup + binary log
(automatic point-in-time recovery). The script here is an additional safety net
before operator-initiated schema changes.

---

## Restore

### Locally (development)

```bash
mysql \
  --host="$DB_HOST" \
  --port="$DB_PORT" \
  --user="$DB_USER" \
  --password="$DB_PASSWORD" \
  --default-character-set=utf8mb4 \
  "$DB_NAME" < backups/database/steavpn-db-YYYYMMDD-HHMMSS.sql
```

If `mysql` is not available on the local machine, run the restore using
the container/image used for the database server (Cloud SQL import from GCS,
etc.).

### Important restore rules

1. Never restore a production backup into a development database that is
   currently serving real sessions / shared between engineers — use a
   throwaway cloned database.
2. Disable foreign key checks are handled inside the SQL headers written by
   the fallback export. `mysqldump` outputs include their own headers.
3. After restore, always re-run the inventory script to confirm tables and
   row counts match expectations:
   ```bash
   node scripts/db-inventory.js
   ```

---

## Verification procedure

Before migration (pre-flight):

```bash
./scripts/backup-database.sh
node scripts/db-inventory.js
# Note: tables + row counts, save inventory file.
```

After migration:

```bash
node scripts/db-inventory.js
# diff vs pre-migration inventory
# users, audit_logs, and schema_migrations must match expectations.
```

---

## Rollback steps for migrations

If a migration fails or the operator detects a post-migration inconsistency:

1. Stop the master API immediately (`SIGTERM`). Do not accept new logins.
2. Create a post-failure backup of the broken state (for forensics):
   ```bash
   ./scripts/backup-database.sh
   # Rename/mark the produced file as POST-FAILURE before restore.
   ```
3. Restore the last verified-good backup from `backups/database/` using the
   restore command above.
4. Re-run `db-inventory.js` and confirm the schema/row counts match the
   pre-migration inventory.
5. Only then restart the master API.
6. Run `npm test` to confirm auth behavior is restored.

Never modify or delete the good backup until the environment is 100% healthy
after an operator acceptance pass.
