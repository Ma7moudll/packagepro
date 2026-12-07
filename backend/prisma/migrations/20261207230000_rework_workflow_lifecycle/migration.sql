-- Mission Stage 5D: rework workflow & production recovery.
-- Deploy order: run this migration BEFORE the code.
--
-- What this adds (all additive; nothing existing is rewritten):
--   * rework_records lifecycle columns — Stage 5C's metrics-only
--     record becomes the workflow entity: status (ReworkStatus),
--     cycle + previousReworkId chain, defectType / requiredWork,
--     the six distinct quantities (produced / defective /
--     required / reworked / accepted / rejected), the
--     over-required justification, assignment (assignedVendorId
--     + append-only assignmentHistory), execution timestamps and
--     actors, and the ANALYTIC-ONLY proposedResponsibleParty.
--     No money columns are added and none are touched: no vendor
--     deduction, no PO cost change, no settlement effect can be
--     expressed through this table.
--   * One new enum: ReworkStatus (REQUESTED / IN_PROGRESS /
--     COMPLETED / CLOSED_ACCEPTED / REOPENED / CLOSED_REJECTED).
--   * Seven AuditAction values for the rework transitions,
--     written through the Stage-5B production-event service.
--   * CHECK constraints keeping every NEW quantity column
--     non-negative.
--
-- PRE-DEPLOYMENT CHECKS (data-dependent failure modes):
--   * Every new column is nullable or carries a constant default
--     (status REQUESTED, cycle 1), so no statement reads or
--     rewrites legacy rows. 5C-era rework rows keep their metrics
--     meaning; their lifecycle columns are simply unrecorded.
--   * The quantity CHECKs are safe on legacy data by
--     construction: a CHECK over a NULL column value evaluates
--     to UNKNOWN, which PostgreSQL treats as passing, and every
--     legacy row has NULL in all six new quantity columns. (This
--     is the pattern the Stage-4.1 review proved: a CHECK only
--     fails on rows where the column is actually populated with
--     a violating value; the new columns have none.)
--   * The previousReworkId self-FK is created over a column that
--     starts entirely NULL, so it cannot fail on legacy rows.
--   * PostgreSQL >= 12 semantics: ALTER TYPE ... ADD VALUE may
--     run inside this migration's transaction; the new values are
--     not USED by any statement in this same migration.
--
-- Forward-only, like the whole line: there is no down migration;
-- rolling back means restoring a backup or a hand-written
-- compensating migration.
--
-- This migration has NOT been applied to any production database.
-- In the authoring environment it was applied, as raw SQL via
-- psql, to an isolated throwaway PostgreSQL 16 cluster together
-- with the full preceding chain (see
-- PHASE-5D-REWORK-WORKFLOW-CLOSURE.md); Prisma's own migrate
-- bookkeeping remains UNVERIFIED there (Prisma engine downloads
-- are prohibited in that environment).

-- CreateEnum
CREATE TYPE "ReworkStatus" AS ENUM ('REQUESTED', 'IN_PROGRESS', 'COMPLETED', 'CLOSED_ACCEPTED', 'REOPENED', 'CLOSED_REJECTED');

-- AlterEnum (AuditAction): Stage-5D rework audit actions
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'REWORK_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'REWORK_REASSIGNED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'REWORK_STARTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'REWORK_COMPLETED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'REWORK_ACCEPTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'REWORK_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'REWORK_REOPENED';

-- AlterTable (rework_records): Stage-5D workflow columns
ALTER TABLE "rework_records" ADD COLUMN "status" "ReworkStatus" NOT NULL DEFAULT 'REQUESTED';
ALTER TABLE "rework_records" ADD COLUMN "cycle" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "rework_records" ADD COLUMN "previousReworkId" TEXT;
ALTER TABLE "rework_records" ADD COLUMN "defectType" TEXT;
ALTER TABLE "rework_records" ADD COLUMN "requiredWork" TEXT;
ALTER TABLE "rework_records" ADD COLUMN "quantityUnit" TEXT;
ALTER TABLE "rework_records" ADD COLUMN "producedQuantity" INTEGER;
ALTER TABLE "rework_records" ADD COLUMN "defectiveQuantity" INTEGER;
ALTER TABLE "rework_records" ADD COLUMN "requiredQuantity" INTEGER;
ALTER TABLE "rework_records" ADD COLUMN "reworkedQuantity" INTEGER;
ALTER TABLE "rework_records" ADD COLUMN "acceptedQuantity" INTEGER;
ALTER TABLE "rework_records" ADD COLUMN "rejectedQuantity" INTEGER;
ALTER TABLE "rework_records" ADD COLUMN "overRequiredJustification" TEXT;
ALTER TABLE "rework_records" ADD COLUMN "assignedVendorId" TEXT;
ALTER TABLE "rework_records" ADD COLUMN "assignmentHistory" JSONB;
ALTER TABLE "rework_records" ADD COLUMN "startedAt" TIMESTAMP(3);
ALTER TABLE "rework_records" ADD COLUMN "startedById" TEXT;
ALTER TABLE "rework_records" ADD COLUMN "completedAt" TIMESTAMP(3);
ALTER TABLE "rework_records" ADD COLUMN "completedById" TEXT;
ALTER TABLE "rework_records" ADD COLUMN "completionEvidenceRef" TEXT;
ALTER TABLE "rework_records" ADD COLUMN "closedAt" TIMESTAMP(3);
ALTER TABLE "rework_records" ADD COLUMN "proposedResponsibleParty" TEXT;

-- AddForeignKey (rework chain)
ALTER TABLE "rework_records" ADD CONSTRAINT "rework_records_previousReworkId_fkey" FOREIGN KEY ("previousReworkId") REFERENCES "rework_records"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "rework_records_assignedVendorId_status_idx" ON "rework_records"("assignedVendorId", "status");

-- Quantity integrity: no negative quantities, ever. NULL (an
-- unrecorded quantity on a legacy or partial record) passes —
-- an unknown quantity is an incomplete-data fact for the
-- metrics layer, never a silent zero and never a violation.
ALTER TABLE "rework_records" ADD CONSTRAINT "rework_records_producedQuantity_nonnegative" CHECK ("producedQuantity" >= 0);
ALTER TABLE "rework_records" ADD CONSTRAINT "rework_records_defectiveQuantity_nonnegative" CHECK ("defectiveQuantity" >= 0);
ALTER TABLE "rework_records" ADD CONSTRAINT "rework_records_requiredQuantity_nonnegative" CHECK ("requiredQuantity" >= 0);
ALTER TABLE "rework_records" ADD CONSTRAINT "rework_records_reworkedQuantity_nonnegative" CHECK ("reworkedQuantity" >= 0);
ALTER TABLE "rework_records" ADD CONSTRAINT "rework_records_acceptedQuantity_nonnegative" CHECK ("acceptedQuantity" >= 0);
ALTER TABLE "rework_records" ADD CONSTRAINT "rework_records_rejectedQuantity_nonnegative" CHECK ("rejectedQuantity" >= 0);
