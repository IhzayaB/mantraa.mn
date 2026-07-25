#!/usr/bin/env bash
set -euo pipefail

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "DATABASE_URL is not set"
  exit 1
fi

BACKUP_DIR="${BACKUP_DIR:-backups/db}"
STAMP="$(date +%Y%m%d-%H%M%S)"
FILE_PATH="${BACKUP_DIR}/backup-${STAMP}.dump"

mkdir -p "${BACKUP_DIR}"

# Custom format supports selective and safer restore via pg_restore.
pg_dump "${DATABASE_URL}" \
  --format=custom \
  --no-owner \
  --no-acl \
  --file="${FILE_PATH}"

if [[ -n "${BACKUP_RETENTION_DAYS:-}" ]]; then
  find "${BACKUP_DIR}" -type f -name '*.dump' -mtime "+${BACKUP_RETENTION_DAYS}" -delete
fi

echo "Backup created: ${FILE_PATH}"
