#!/usr/bin/env bash
set -euo pipefail

DB_PATH="${1:-${VIRTUSIM_DB_PATH:-/var/lib/virtusim/virtusim.db}}"
BACKUP_DIR="${2:-/var/backups/virtusim}"
mkdir -p "${BACKUP_DIR}"

STAMP="$(date -u +%Y%m%d-%H%M%SZ)"
DEST="${BACKUP_DIR}/virtusim-${STAMP}.db"

if ! command -v sqlite3 >/dev/null 2>&1; then
  echo "error: sqlite3 CLI is required for online WAL backup" >&2
  exit 1
fi

if [[ ! -f "${DB_PATH}" ]]; then
  echo "error: database not found at ${DB_PATH}" >&2
  exit 1
fi

sqlite3 "${DB_PATH}" ".backup '${DEST}'"
sqlite3 "${DEST}" "PRAGMA integrity_check;" | grep -qx "ok"
echo "[virtusim-backup] verified online WAL snapshot created: ${DEST}"
