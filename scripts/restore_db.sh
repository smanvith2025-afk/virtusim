#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <backup-file.db> [target-db-path]" >&2
  exit 1
fi

SRC_BACKUP="$1"
TARGET_DB="${2:-${VIRTUSIM_DB_PATH:-/var/lib/virtusim/virtusim.db}}"

if [[ ! -f "${SRC_BACKUP}" ]]; then
  echo "error: backup file not found: ${SRC_BACKUP}" >&2
  exit 1
fi

sqlite3 "${SRC_BACKUP}" "PRAGMA integrity_check;" | grep -qx "ok"

if [[ -f "${TARGET_DB}" ]]; then
  SAFETY="${TARGET_DB}.pre-restore-$(date -u +%Y%m%d-%H%M%SZ)"
  sqlite3 "${TARGET_DB}" ".backup '${SAFETY}'"
  echo "[virtusim-restore] saved safety backup to ${SAFETY}"
fi

rm -f "${TARGET_DB}-wal" "${TARGET_DB}-shm"
cp "${SRC_BACKUP}" "${TARGET_DB}"
sqlite3 "${TARGET_DB}" "PRAGMA wal_checkpoint(TRUNCATE); PRAGMA integrity_check;" | grep -qx "ok"
echo "[virtusim-restore] restored and verified ${TARGET_DB}"
