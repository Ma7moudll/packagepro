-- Mission Stage 5C: production QA workflow & quality decisions.
-- Deploy order: run this migration BEFORE the code.
--
-- What this adds (all additive; nothing existing is rewritten):
--   * quality_inspections — one durable record per QA inspection
--     of a production run, with the checklist definition
--     snapshotted onto the row and per-item results in JSON.
--     Append-only history: follow-up inspections chain through
--     previousInspectionId instead of overwriting.
--   * quality_decisions — the D2 disposition for ONE inspection
--     (inspectionId unique: one decision per inspection, final at
--     creation). Conditions are frozen JSON on the row.
--   * quality_customer_approvals — D3: a recorded customer
--     approval of ONE product-affecting condition, binding the
--     decision + condition id + the sha256 of the condition's
--     exact text. Unique per (decisionId, conditionId).
--   * rework_records — D9 rework METRICS only (cycles vs affected
--     units kept separate). No money columns exist here by
--     design: no vendor deduction, no PO cost change, no
--     settlement effect.
--   * samples.supersededById — D5: sample history becomes a
--     chain. Nullable; every legacy row keeps supersededById
--     NULL and its existing meaning (it was the single live row
--     for its run when written). No sample row is touched.
--   * Ten AuditAction values for the QA transitions, written
--     through the Stage-5B production-event service.
--   * Two new enums: QualityDisposition (the five D2 values;
--     PENDING_INSPECTION is the derived pre-decision state and is
--     never stored on a decision row) and
--     QualityInspectionStatus (DRAFT / SUBMITTED).
--
-- PRE-DEPLOYMENT CHECKS (data-dependent failure modes):
--   * None of the CREATE TABLE / CREATE TYPE / ADD COLUMN
--     statements reads existing data, so none can fail on legacy
--     content. The unique constraints are on the NEW tables,
--     which are empty at creation.
--   * The samples self-FK is created over a column that starts
--     entirely NULL, so it cannot fail on legacy rows either.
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
-- PHASE-5C-QA-QUALITY-DECISIONS-CLOSURE.md); Prisma's own migrate
-- bookkeeping remains UNVERIFIED there (Prisma engine downloads
-- are prohibited in that environment).

-- CreateEnum
CREATE TYPE "QualityDisposition" AS ENUM ('PENDING_INSPECTION', 'PASSED', 'CONDITIONALLY_ACCEPTED', 'REWORK_REQUIRED', 'REJECTED');

-- CreateEnum
CREATE TYPE "QualityInspectionStatus" AS ENUM ('DRAFT', 'SUBMITTED');

-- AlterEnum (AuditAction): Stage-5C QA audit actions
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'QA_INSPECTION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'QA_CHECKLIST_SAVED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'QA_INSPECTION_SUBMITTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'QUALITY_DECISION_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'QA_CONDITIONAL_ACCEPTANCE_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'QA_CUSTOMER_APPROVAL_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'QA_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'QA_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PRODUCTION_COMPLETED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'ORDER_READY_FOR_SHIPPING';

-- AlterTable (samples): D5 sample chain
ALTER TABLE "samples" ADD COLUMN "supersededById" TEXT;

-- CreateTable
CREATE TABLE "quality_inspections" (
    "id" TEXT NOT NULL,
    "productionId" TEXT NOT NULL,
    "poId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "inspectorId" TEXT NOT NULL,
    "status" "QualityInspectionStatus" NOT NULL DEFAULT 'DRAFT',
    "checklistVersion" TEXT NOT NULL,
    "checklistDefinition" JSONB NOT NULL,
    "items" JSONB NOT NULL,
    "notes" TEXT,
    "evidenceRefs" TEXT[],
    "previousInspectionId" TEXT,
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quality_inspections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quality_decisions" (
    "id" TEXT NOT NULL,
    "inspectionId" TEXT NOT NULL,
    "productionId" TEXT NOT NULL,
    "poId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "disposition" "QualityDisposition" NOT NULL,
    "decidedById" TEXT NOT NULL,
    "decidedByRole" TEXT NOT NULL,
    "reason" TEXT,
    "conditions" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quality_decisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quality_customer_approvals" (
    "id" TEXT NOT NULL,
    "decisionId" TEXT NOT NULL,
    "inspectionId" TEXT NOT NULL,
    "conditionId" TEXT NOT NULL,
    "conditionTextHash" TEXT NOT NULL,
    "customerUserId" TEXT NOT NULL,
    "recordedById" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "evidenceRef" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quality_customer_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rework_records" (
    "id" TEXT NOT NULL,
    "decisionId" TEXT NOT NULL,
    "productionId" TEXT NOT NULL,
    "poId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "affectedQuantity" INTEGER,
    "affectedScope" TEXT,
    "decidedAt" TIMESTAMP(3) NOT NULL,
    "reinspectionId" TEXT,
    "reinspectedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rework_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "samples_productionId_idx" ON "samples"("productionId");
CREATE INDEX "samples_supersededById_idx" ON "samples"("supersededById");
CREATE INDEX "quality_inspections_productionId_createdAt_idx" ON "quality_inspections"("productionId", "createdAt");
CREATE INDEX "quality_inspections_poId_idx" ON "quality_inspections"("poId");
CREATE INDEX "quality_inspections_orderId_idx" ON "quality_inspections"("orderId");
CREATE UNIQUE INDEX "quality_decisions_inspectionId_key" ON "quality_decisions"("inspectionId");
CREATE INDEX "quality_decisions_productionId_createdAt_idx" ON "quality_decisions"("productionId", "createdAt");
CREATE INDEX "quality_decisions_orderId_idx" ON "quality_decisions"("orderId");
CREATE UNIQUE INDEX "quality_customer_approvals_decisionId_conditionId_key" ON "quality_customer_approvals"("decisionId", "conditionId");
CREATE INDEX "quality_customer_approvals_inspectionId_idx" ON "quality_customer_approvals"("inspectionId");
CREATE UNIQUE INDEX "rework_records_decisionId_key" ON "rework_records"("decisionId");
CREATE INDEX "rework_records_productionId_createdAt_idx" ON "rework_records"("productionId", "createdAt");
CREATE INDEX "rework_records_orderId_idx" ON "rework_records"("orderId");

-- AddForeignKey
ALTER TABLE "samples" ADD CONSTRAINT "samples_supersededById_fkey" FOREIGN KEY ("supersededById") REFERENCES "samples"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_productionId_fkey" FOREIGN KEY ("productionId") REFERENCES "productions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_poId_fkey" FOREIGN KEY ("poId") REFERENCES "purchase_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_inspectorId_fkey" FOREIGN KEY ("inspectorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_previousInspectionId_fkey" FOREIGN KEY ("previousInspectionId") REFERENCES "quality_inspections"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "quality_decisions" ADD CONSTRAINT "quality_decisions_inspectionId_fkey" FOREIGN KEY ("inspectionId") REFERENCES "quality_inspections"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "quality_decisions" ADD CONSTRAINT "quality_decisions_productionId_fkey" FOREIGN KEY ("productionId") REFERENCES "productions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "quality_decisions" ADD CONSTRAINT "quality_decisions_poId_fkey" FOREIGN KEY ("poId") REFERENCES "purchase_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "quality_decisions" ADD CONSTRAINT "quality_decisions_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "quality_decisions" ADD CONSTRAINT "quality_decisions_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "quality_customer_approvals" ADD CONSTRAINT "quality_customer_approvals_decisionId_fkey" FOREIGN KEY ("decisionId") REFERENCES "quality_decisions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "quality_customer_approvals" ADD CONSTRAINT "quality_customer_approvals_inspectionId_fkey" FOREIGN KEY ("inspectionId") REFERENCES "quality_inspections"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "quality_customer_approvals" ADD CONSTRAINT "quality_customer_approvals_customerUserId_fkey" FOREIGN KEY ("customerUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "quality_customer_approvals" ADD CONSTRAINT "quality_customer_approvals_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "rework_records" ADD CONSTRAINT "rework_records_decisionId_fkey" FOREIGN KEY ("decisionId") REFERENCES "quality_decisions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "rework_records" ADD CONSTRAINT "rework_records_productionId_fkey" FOREIGN KEY ("productionId") REFERENCES "productions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "rework_records" ADD CONSTRAINT "rework_records_poId_fkey" FOREIGN KEY ("poId") REFERENCES "purchase_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "rework_records" ADD CONSTRAINT "rework_records_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "rework_records" ADD CONSTRAINT "rework_records_reinspectionId_fkey" FOREIGN KEY ("reinspectionId") REFERENCES "quality_inspections"("id") ON DELETE SET NULL ON UPDATE CASCADE;
