-- Mission Stage 5B (D7): production & sample event audit actions.
-- Deploy order: run this migration BEFORE the code.
--
-- The unified production/sample event foundation writes to the
-- EXISTING audit_logs table through the production-event service.
-- AuditLog already carries everything an event needs — the actor
-- (userId FK), the action, a resource string for the subject
-- entity, a details JSON for the order/PO/run linkage + the
-- actor's role at emission time + safe structured metadata, and
-- the success flag — so NO new table and NO new column is needed.
-- The only schema gap was the AuditAction enum: it had no
-- PRODUCTION_ / SAMPLE_ / communication values at all (production
-- and sample actions wrote zero audit rows before this stage).
--
-- All changes are additive enum values (the ADD VALUE IF NOT
-- EXISTS pattern of the earlier audit-action migrations). No
-- existing row, price, order, payment, PO, production or sample
-- is touched. Forward-only, like the whole line: there is no
-- down migration; rolling back means restoring a backup or a
-- hand-written compensating migration.
--
-- PRE-DEPLOYMENT CHECK: none — enum extension has no
-- data-dependent failure mode. (PostgreSQL >= 12 semantics:
-- ADD VALUE may run inside this migration's transaction; the new
-- values are not USED by any statement in this same migration.)
--
-- This migration has NOT been applied to any production database.
-- In the authoring environment it was applied, as raw SQL via
-- psql, to an isolated throwaway PostgreSQL 16 cluster together
-- with the full preceding chain (see PHASE-5B-D6-D7-CLOSURE.md);
-- Prisma's own migrate bookkeeping remains UNVERIFIED there
-- (Prisma engine downloads are prohibited in that environment).
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PRODUCTION_STARTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PRODUCTION_PROGRESS_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PRODUCTION_STATUS_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SAMPLE_UPLOADED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SAMPLE_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SAMPLE_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SAMPLE_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SAMPLE_SUPERSEDED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'VENDOR_COMMUNICATION_RECORDED';
