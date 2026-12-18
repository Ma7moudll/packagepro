#!/usr/bin/env bash
# PackagePro backup: PostgreSQL dump + backend .data (uploads and private
# artwork reviews) from the running Compose stack, with SHA-256 checksums.
#
# Usage:  BACKUP_DIR=/path/to/backups ./scripts/backup.sh
# Optional: COMPOSE_PROJECT_NAME / COMPOSE_FILE select the stack.
#
# No secrets are read or printed: pg_dump runs inside the postgres
# container using its own environment. The backup directory must be
# outside the repository and should be copied off-host; a backup that
# only exists on the same disk is not a backup. See
# docs/BACKUP-RESTORE.md for limits and the restore runbook.
set -euo pipefail
# Backup files contain the full database (including password hashes) and
# private artwork reviews: nothing created here may be world-readable.
umask 077

: "${BACKUP_DIR:?Set BACKUP_DIR to the directory that receives the backup}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DEST="$BACKUP_DIR/packagepro-$STAMP"
if [ -e "$DEST" ]; then
  echo "Refusing: $DEST already exists; not overwriting an earlier backup." >&2
  exit 1
fi
mkdir -p "$DEST"
# Only the backup directory itself is tightened; nothing outside it.
chmod 700 "$DEST"

# COMPOSE_FILE (single path or colon-separated list) is honored by
# docker compose itself; only default the file when it is unset.
compose() {
  if [ -n "${COMPOSE_FILE:-}" ]; then docker compose "$@";
  else docker compose -f docker-compose.yml "$@"; fi
}

echo "Backing up PostgreSQL..."
compose exec -T postgres pg_dump -U packagepro -d packagepro -Fc > "$DEST/postgres.dump"

echo "Backing up backend .data (uploads + private artwork reviews)..."
compose exec -T backend tar czf - -C /app/backend/.data . > "$DEST/backend-data.tar.gz"

(cd "$DEST" && sha256sum postgres.dump backend-data.tar.gz > SHA256SUMS)
chmod 600 "$DEST/postgres.dump" "$DEST/backend-data.tar.gz" "$DEST/SHA256SUMS"
echo "Backup complete: $DEST"
cat "$DEST/SHA256SUMS"
