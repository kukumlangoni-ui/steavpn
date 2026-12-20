#!/bin/bash
# STEA VPN Database backup script
# Reads credentials from .env environment variables (never prints passwords).
# Backups are written to backups/database/steavpn-db-YYYYMMDD-HHMMSS.sql
#
# Usage:
#   ./scripts/backup-database.sh

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BACKUP_DIR="$ROOT_DIR/backups/database"
mkdir -p "$BACKUP_DIR"

# Load .env (avoid exporting passwords into logs/history)
if [ -f "$ROOT_DIR/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  . "$ROOT_DIR/.env"
  set +a
fi

DB_HOST="${DB_HOST:-localhost}"
DB_PORT="${DB_PORT:-3306}"
DB_USER="${DB_USER:-root}"
DB_PASSWORD="${DB_PASSWORD:-}"
DB_NAME="${DB_NAME:-steavpn_dev}"

TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
OUTFILE="$BACKUP_DIR/steavpn-db-${TIMESTAMP}.sql"

echo "[backup] target=$DB_NAME output=$OUTFILE"

# Strategy A: mysqldump (preferred if available and DB server is reachable)
if command -v mysqldump >/dev/null 2>&1; then
  if [ -n "$DB_PASSWORD" ]; then
    MYSQL_PWD="$DB_PASSWORD" mysqldump \
      --host="$DB_HOST" \
      --port="$DB_PORT" \
      --user="$DB_USER" \
      --single-transaction \
      --routines \
      --triggers \
      --quick \
      --default-character-set=utf8mb4 \
      "$DB_NAME" > "$OUTFILE"
  else
    mysqldump \
      --host="$DB_HOST" \
      --port="$DB_PORT" \
      --user="$DB_USER" \
      --single-transaction \
      --routines \
      --triggers \
      --quick \
      --default-character-set=utf8mb4 \
      "$DB_NAME" > "$OUTFILE"
  fi
else
  echo "[backup] mysqldump not found; using Node read-only SQL dump fallback."
  node "$ROOT_DIR/scripts/backup-database-fallback.js" --out "$OUTFILE"
fi

# Verify
if [ ! -s "$OUTFILE" ]; then
  echo "[backup] FAILED: output file is missing or empty" >&2
  exit 1
fi

BYTES="$(wc -c < "$OUTFILE" | tr -d ' ')"
HEAD="$(head -n 3 "$OUTFILE" | tr -d '\r')"
if ! grep -qE 'CREATE TABLE|CREATE DATABASE|-- MySQL dump|-- MariaDB|Table structure' "$OUTFILE"; then
  echo "[backup] FAILED: backup does not appear to contain SQL structure" >&2
  echo "[backup] head of file: $HEAD" >&2
  exit 1
fi

echo "[backup] SUCCESS: size=${BYTES} bytes"
echo "[backup] file: $OUTFILE"
