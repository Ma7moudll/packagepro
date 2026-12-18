#!/usr/bin/env bash
# PackagePro restore from a backup created by scripts/backup.sh.
#
# DESTRUCTIVE: replaces the target stack's database contents and .data.
# Refuses to run without two explicit confirmations and a verified,
# complete backup; all validation happens before the backend is stopped.
#
# Usage:
#   CONFIRM_RESTORE=yes CONFIRM_RESTORE_PROJECT=<compose-project-name> \
#     BACKUP_DIR=/path/to/backups/packagepro-<stamp> ./scripts/restore.sh
# Optional: COMPOSE_PROJECT_NAME / COMPOSE_FILE select the target stack.
# CONFIRM_RESTORE_PROJECT must exactly match the target stack identity
# printed by this script. For a drill, point COMPOSE_PROJECT_NAME at an
# isolated project first; never rehearse against a stack holding real
# data. See docs/BACKUP-RESTORE.md.
set -euo pipefail

: "${BACKUP_DIR:?Set BACKUP_DIR to one backup directory (containing SHA256SUMS)}"
if [ "${CONFIRM_RESTORE:-}" != "yes" ]; then
  echo "Refusing: set CONFIRM_RESTORE=yes to replace the target database and .data." >&2
  exit 1
fi
# COMPOSE_FILE (single path or colon-separated list) is honored by
# docker compose itself; only default the file when it is unset.
compose() {
  if [ -n "${COMPOSE_FILE:-}" ]; then docker compose "$@";
  else docker compose -f docker-compose.yml "$@"; fi
}

# --- Validate the backup is complete and intact, before touching anything.
for f in postgres.dump backend-data.tar.gz SHA256SUMS; do
  if [ ! -s "$BACKUP_DIR/$f" ]; then
    echo "Refusing: backup is incomplete, $BACKUP_DIR/$f is missing or empty." >&2
    exit 1
  fi
done
for f in postgres.dump backend-data.tar.gz; do
  if ! grep -Eq "^[0-9a-f]{64} [ *]$f\$" "$BACKUP_DIR/SHA256SUMS"; then
    echo "Refusing: SHA256SUMS has no checksum entry for $f." >&2
    exit 1
  fi
done
echo "Verifying backup integrity..."
(cd "$BACKUP_DIR" && sha256sum -c SHA256SUMS)
# A corrupt archive must also be rejected before the backend stops.
tar tzf "$BACKUP_DIR/backend-data.tar.gz" > /dev/null

# --- Resolve and confirm the exact target stack identity.
PROJECT="${COMPOSE_PROJECT_NAME:-}"
if [ -z "$PROJECT" ]; then
  PROJECT="$(compose config 2>/dev/null | awk '/^name:/{print $2; exit}')"
fi
if [ -z "$PROJECT" ]; then
  echo "Refusing: could not determine the target Compose project identity." >&2
  exit 1
fi
echo "Restore target stack: $PROJECT"
echo "Backup source: $BACKUP_DIR"
if [ "${CONFIRM_RESTORE_PROJECT:-}" != "$PROJECT" ]; then
  echo "Refusing: set CONFIRM_RESTORE_PROJECT=$PROJECT to confirm this exact target." >&2
  exit 1
fi

# --- From here the backend is stopped; any failure must try to bring it
# back and must never report success. A failed restore may leave the
# database and .data inconsistent: verify before reopening traffic.
BACKEND_STOPPED=0
on_exit() {
  status=$?
  if [ "$status" -ne 0 ] && [ "$BACKEND_STOPPED" = "1" ]; then
    echo "Restore FAILED (exit $status). The database and .data may be inconsistent; do not reopen traffic until verified." >&2
    echo "Attempting to restart backend..." >&2
    if compose start backend; then
      echo "Backend restart attempted and reported success; restore itself still FAILED." >&2
    else
      echo "Backend restart ALSO FAILED; manual intervention required. Original restore failure above stands." >&2
    fi
  fi
  exit "$status"
}
trap on_exit EXIT

echo "Stopping backend so nothing writes during restore..."
compose stop backend
BACKEND_STOPPED=1

echo "Restoring PostgreSQL..."
# --single-transaction: the whole restore commits or rolls back as one,
# so a mid-restore failure cannot leave a half-restored database.
compose exec -T postgres pg_restore -U packagepro -d packagepro --clean --if-exists --single-transaction < "$BACKUP_DIR/postgres.dump"

echo "Restoring backend .data..."
compose run --rm --no-deps -T backend sh -c 'rm -rf /app/backend/.data/* /app/backend/.data/.[!.]* 2>/dev/null; tar xzf - -C /app/backend/.data' < "$BACKUP_DIR/backend-data.tar.gz"

echo "Starting backend..."
compose start backend
BACKEND_STOPPED=0
echo "Restore complete. Verify /health/ready before reopening traffic."
