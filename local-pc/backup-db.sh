#!/usr/bin/env bash
set -euo pipefail

# Kora POS Local PC - Automated PostgreSQL Backup with 30-day rotation
# Usage: BACKUP_DIR="/Volumes/USB/KoraBackups" bash local-pc/backup-db.sh

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKUP_DIR="${BACKUP_DIR:-$SCRIPT_DIR/backups}"
CONTAINER_NAME="${KORA_PG_CONTAINER:-kora-pos-postgres}"
DB_USER="${POSTGRES_USER:-pos_admin}"
DB_NAME="${POSTGRES_DB:-pos_platform}"
RETENTION_COUNT="${BACKUP_RETENTION_COUNT:-30}"

mkdir -p "$BACKUP_DIR"

STAMP="$(date +%Y-%m-%d_%H-%M-%S)"
OUT_FILE="$BACKUP_DIR/kora-pos-backup-$STAMP.sql.gz"

echo "[Kora POS Backup] Exportando base de datos desde $CONTAINER_NAME..."
docker exec "$CONTAINER_NAME" pg_dump -U "$DB_USER" -d "$DB_NAME" --no-owner --clean --if-exists | gzip > "$OUT_FILE"

echo "[Kora POS Backup] Respaldo creado: $OUT_FILE"

# Keep only the latest N backups to avoid filling the client's disk
ls -1t "$BACKUP_DIR"/kora-pos-backup-*.sql.gz 2>/dev/null | tail -n +$((RETENTION_COUNT + 1)) | xargs -r rm -f || true
echo "[Kora POS Backup] Rotación completada (se conservan los últimos $RETENTION_COUNT respaldos)."
