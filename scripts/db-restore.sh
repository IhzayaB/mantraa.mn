#!/usr/bin/env bash
set -euo pipefail

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "DATABASE_URL is not set"
  exit 1
fi

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <backup-file.dump>"
  exit 1
fi

BACKUP_FILE="$1"

if [[ ! -f "${BACKUP_FILE}" ]]; then
  echo "Backup file not found: ${BACKUP_FILE}"
  exit 1
fi

if [[ "${RESTORE_CONFIRM:-}" != "YES" ]]; then
  echo "Refusing to restore without RESTORE_CONFIRM=YES"
  echo "Example: RESTORE_CONFIRM=YES npm run db:restore -- backups/db/backup-YYYYMMDD-HHMMSS.dump"
  exit 1
fi

# --clean + --if-exists drops/recreates objects from the backup content.
pg_restore "${DATABASE_URL}" \
  --clean \
  --if-exists \
  --no-owner \
  --no-acl \
  --single-transaction \
  "${BACKUP_FILE}"

echo "Restore complete from: ${BACKUP_FILE}"
