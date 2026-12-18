# Backup & Restore Runbook

## What is backed up

`scripts/backup.sh` captures, from the running Compose stack:

1. `postgres.dump` — full PostgreSQL dump (`pg_dump -Fc`) of the
   `packagepro` database.
2. `backend-data.tar.gz` — the backend `.data` volume: local uploads and
   the local-only private artwork reviews. Required even when S3 is
   configured, because artwork reviews never leave local disk in code.
3. `SHA256SUMS` — checksums verified before any restore.

Redis is deliberately not backed up: it holds queues/cache/session
blacklists that are rebuilt or safely expire; restoring stale queue state
would be worse than losing it.

## Taking a backup

```bash
BACKUP_DIR=/srv/packagepro-backups ./scripts/backup.sh
```

- No secrets are read or printed; `pg_dump` runs inside the postgres
  container with its own environment.
- Backup files are private by construction: the script sets `umask 077`,
  the backup directory is mode `700`, and `postgres.dump`,
  `backend-data.tar.gz`, and `SHA256SUMS` are mode `600`. The dump
  contains password hashes and the tar contains private artwork reviews,
  so keep those permissions when copying off-host.
- Copy the resulting directory **off-host** (object storage or another
  machine). A backup on the same disk does not survive disk loss.
- Suggested starting retention (operator decision, not enforced by the
  script): 7 daily, 4 weekly, 3 monthly. The script never deletes
  anything; prune explicitly.
- The dump is taken online; `pg_dump` gives a transaction-consistent
  snapshot. The `.data` tar is not atomic with the dump: a file uploaded
  during the backup window may exist in one and not the other. Acceptable
  at current scale; quiesce uploads first if that ever matters.

## Restoring

Restore is destructive: it replaces the target stack's database contents
and `.data`. Two confirmations are required, and all validation happens
before the backend is stopped:

1. `CONFIRM_RESTORE=yes` — explicit intent to replace data.
2. `CONFIRM_RESTORE_PROJECT=<name>` — must exactly match the target
   Compose project identity the script resolves and prints
   (`COMPOSE_PROJECT_NAME`, or the name from `docker compose config`).
   An empty or unresolvable identity is refused.

Before stopping anything the script also verifies the backup is
complete (`postgres.dump`, `backend-data.tar.gz`, and `SHA256SUMS` all
present and non-empty, with a checksum entry for each file), that the
checksums match, and that the tar archive is readable. An incomplete or
corrupt backup is rejected without touching the database or backend.

```bash
CONFIRM_RESTORE=yes \
CONFIRM_RESTORE_PROJECT=packagepro \
BACKUP_DIR=/srv/packagepro-backups/packagepro-<stamp> \
./scripts/restore.sh
```

The database restore runs with `pg_restore --single-transaction`, so it
commits or rolls back as one unit. If any step fails after the backend
is stopped, the script attempts to restart the backend, reports both the
restore failure and the restart outcome, and exits non-zero — it never
reports success. A failed restore may still leave the database and
`.data` inconsistent with each other; do not reopen traffic until you
have verified both.

Then verify before reopening traffic:

1. `GET /health` → `status: ok` (liveness).
2. `GET /health/ready` → `status: ready` with database and redis `ok`.
3. Spot-check one uploaded file and one private artwork review.

## Restore drill (isolated, never on real data)

Rehearse against a throwaway Compose project so no existing stack or
database is touched:

```bash
export COMPOSE_PROJECT_NAME=packagepro-restore-drill
docker compose up -d postgres redis backend   # isolated project/volumes
BACKUP_DIR=/tmp/drill-backups ./scripts/backup.sh
# ... change or delete data in the drill stack ...
CONFIRM_RESTORE=yes CONFIRM_RESTORE_PROJECT=packagepro-restore-drill \
  BACKUP_DIR=/tmp/drill-backups/packagepro-<stamp> \
  ./scripts/restore.sh
docker compose down -v                        # removes only drill volumes
```

## Limits and assumptions

- Single-host Compose deployment; the `.data` volume is single-instance
  (not shared between replicas), so backup/restore assume one backend.
- No point-in-time recovery: restore returns to the backup moment.
  RPO equals your backup interval; RTO is dominated by dump size and
  off-host copy speed.
- S3-stored uploads (when S3 is activated) are outside this backup;
  enable bucket versioning/replication on the provider side.
- Secrets and environment configuration are not in the backup by design;
  keep them in the secret manager and re-apply them on a new host.
