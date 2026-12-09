-- Mission Phase B (F2): supplier product/material capability +
-- routing review. Deploy order: run this migration BEFORE the code.
--
-- What this adds (all additive; nothing existing is rewritten):
--   * vendor_capabilities.materialCode — the material dimension
--     of a capability row (DEC-1), a nullable FK to
--     materials(code). NULL = material capability UNKNOWN /
--     UNVERIFIED (decision B1): never a wildcard, never
--     eligibility for a material-bearing request. NO default and
--     NO backfill — 100% of pre-existing capability rows are NULL
--     on this column at migration time by construction, and a
--     row's material eligibility is established only through the
--     audited admin completion workflow.
--   * supplier_routing_reviews — the persisted record of a
--     supplier-routing failure on one (order, product-type
--     group) (DEC-8 + B3). It records the failure and the admin
--     decision; it stores NO cost and NO eligibility grant — the
--     directed retry re-runs the cost engine on current data.
--   * Three AuditAction values for the review lifecycle.
--
-- PRE-DEPLOYMENT CHECKS (data-dependent failure modes):
--   * Every statement is safe on legacy rows: the new column is
--     nullable with no default, the new table starts empty, and
--     the enum additions are value-only.
--   * NO unique constraint is created on the capability tuple
--     (productId, boxType, pricingFamily, materialCode):
--     PostgreSQL treats NULLs as distinct, so such a constraint
--     cannot enforce uniqueness over nullable scope columns.
--     Duplicate prevention is the admin validator + the atomic
--     replace-set (a preflight duplicate report ships with the
--     Phase B bundle).
--   * The one-OPEN-review-per-group rule IS enforceable, because
--     "status" is NOT NULL: it is the partial unique index below.
--     Like the Stage-4 live-commitment index it is migration-
--     only SQL; Prisma cannot model partial indexes, so
--     schema.prisma deliberately does not declare it.
--   * Enum values, once added, are effectively irreversible
--     without an enum-type rebuild; a rollback is a compensating
--     FORWARD migration, never an edit to this file.
--
-- PostgreSQL >= 12 semantics: ALTER TYPE ... ADD VALUE may not
-- run inside a transaction block together with statements that
-- USE the new values. Nothing in this migration uses them (the
-- values are written by application code after deploy), so the
-- additions are safe in Prisma's per-migration transaction — the
-- same pattern as the Stage 4 / 5B / 5D migrations.

-- AlterTable: the capability material dimension (DEC-1, B1).
ALTER TABLE "vendor_capabilities" ADD COLUMN "materialCode" TEXT;

ALTER TABLE "vendor_capabilities" ADD CONSTRAINT "vendor_capabilities_materialCode_fkey"
    FOREIGN KEY ("materialCode") REFERENCES "materials"("code") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "vendor_capabilities_materialCode_idx" ON "vendor_capabilities"("materialCode");

-- CreateEnum: the routing review lifecycle.
CREATE TYPE "SupplierRoutingReviewStatus" AS ENUM ('OPEN', 'RESOLVED', 'DISMISSED');

-- CreateTable: the routing review record (DEC-8, B3).
CREATE TABLE "supplier_routing_reviews" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "productType" TEXT NOT NULL,
    "status" "SupplierRoutingReviewStatus" NOT NULL DEFAULT 'OPEN',
    "routedVendorId" TEXT,
    "routedVendorName" TEXT,
    "failureReason" TEXT NOT NULL,
    "failureDetail" TEXT NOT NULL,
    "spec" JSONB NOT NULL,
    "resolvedVendorId" TEXT,
    "resolvedVendorName" TEXT,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolutionNote" TEXT,
    "resolvedRfqId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "supplier_routing_reviews_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "supplier_routing_reviews_orderId_idx" ON "supplier_routing_reviews"("orderId");
CREATE INDEX "supplier_routing_reviews_status_idx" ON "supplier_routing_reviews"("status");
CREATE INDEX "supplier_routing_reviews_routedVendorId_idx" ON "supplier_routing_reviews"("routedVendorId");
CREATE INDEX "supplier_routing_reviews_resolvedVendorId_idx" ON "supplier_routing_reviews"("resolvedVendorId");

ALTER TABLE "supplier_routing_reviews" ADD CONSTRAINT "supplier_routing_reviews_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "supplier_routing_reviews" ADD CONSTRAINT "supplier_routing_reviews_routedVendorId_fkey"
    FOREIGN KEY ("routedVendorId") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "supplier_routing_reviews" ADD CONSTRAINT "supplier_routing_reviews_resolvedVendorId_fkey"
    FOREIGN KEY ("resolvedVendorId") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "supplier_routing_reviews" ADD CONSTRAINT "supplier_routing_reviews_resolvedRfqId_fkey"
    FOREIGN KEY ("resolvedRfqId") REFERENCES "supplier_rfqs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- At most one OPEN review per (order, product-type group).
-- Repeated failures refresh the OPEN row; they never duplicate
-- it. "status" is NOT NULL, so a partial unique index CAN
-- enforce this (unlike the nullable capability tuple above).
CREATE UNIQUE INDEX "supplier_routing_reviews_one_open_per_group_key"
    ON "supplier_routing_reviews" ("orderId", "productType")
    WHERE "status" = 'OPEN';

-- AlterEnum: the review lifecycle audit actions.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'ROUTING_REVIEW_OPENED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'ROUTING_REVIEW_RESOLVED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'ROUTING_REVIEW_DISMISSED';
