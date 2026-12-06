-- Mission Stage 3 (roadmap step 3): the supplier cost engine's
-- data basis + the supplier RFQ cycle. Deploy order: run this
-- migration BEFORE the code. All changes are additive:
--   * vendor_price_tiers gains approvalStatus (default
--     'approved' — until now the ONLY tier writer was the admin
--     service, so an entered tier was approved by the act of
--     entry; the default preserves exactly that for existing
--     rows) and currency (default 'EGP', the only currency the
--     tier writer validated). The supplier-cost engine reads
--     only approved, active, in-window tiers.
--   * Three new tables for the RFQ cycle (supplier_rfqs,
--     supplier_rfq_invitations, supplier_rfq_responses), all
--     starting empty, plus their status enums and five audit
--     actions.
-- Nothing in this migration changes any existing price, quote,
-- order, or PO row. It has NOT been applied to any database in
-- the authoring environment and is unverified against a real
-- PostgreSQL (see STAGE3-REPORT.md).
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SUPPLIER_RFQ_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SUPPLIER_RFQ_RESPONSE_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SUPPLIER_RFQ_RESPONSE_APPROVED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SUPPLIER_RFQ_RESPONSE_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SUPPLIER_RFQ_CLOSED';

ALTER TABLE "vendor_price_tiers" ADD COLUMN "approvalStatus" TEXT NOT NULL DEFAULT 'approved';
ALTER TABLE "vendor_price_tiers" ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'EGP';

CREATE TYPE "SupplierRfqStatus" AS ENUM ('OPEN', 'APPROVED', 'CLOSED', 'EXPIRED');
CREATE TYPE "SupplierRfqInvitationStatus" AS ENUM ('INVITED', 'RESPONDED', 'DECLINED', 'EXPIRED');
CREATE TYPE "SupplierRfqResponseStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED');

CREATE TABLE "supplier_rfqs" (
    "id" TEXT NOT NULL,
    "quoteRequestId" TEXT,
    "orderId" TEXT,
    "productId" TEXT,
    "productSlug" TEXT,
    "materialCode" TEXT,
    "quantity" INTEGER NOT NULL,
    "configuration" JSONB NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'EGP',
    "status" "SupplierRfqStatus" NOT NULL DEFAULT 'OPEN',
    "responseDeadline" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "supplier_rfqs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "supplier_rfq_invitations" (
    "id" TEXT NOT NULL,
    "rfqId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "status" "SupplierRfqInvitationStatus" NOT NULL DEFAULT 'INVITED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "supplier_rfq_invitations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "supplier_rfq_responses" (
    "id" TEXT NOT NULL,
    "invitationId" TEXT NOT NULL,
    "rfqId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "unitCost" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'EGP',
    "leadTimeDays" INTEGER,
    "terms" TEXT,
    "validUntil" TIMESTAMP(3) NOT NULL,
    "status" "SupplierRfqResponseStatus" NOT NULL DEFAULT 'PENDING',
    "approvedTierId" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "supplier_rfq_responses_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "supplier_rfqs_quoteRequestId_idx" ON "supplier_rfqs"("quoteRequestId");
CREATE INDEX "supplier_rfqs_orderId_idx" ON "supplier_rfqs"("orderId");
CREATE INDEX "supplier_rfqs_status_idx" ON "supplier_rfqs"("status");
CREATE INDEX "supplier_rfqs_createdAt_idx" ON "supplier_rfqs"("createdAt");
CREATE INDEX "supplier_rfq_invitations_vendorId_idx" ON "supplier_rfq_invitations"("vendorId");
CREATE UNIQUE INDEX "supplier_rfq_invitations_rfqId_vendorId_key" ON "supplier_rfq_invitations"("rfqId", "vendorId");
CREATE UNIQUE INDEX "supplier_rfq_responses_invitationId_key" ON "supplier_rfq_responses"("invitationId");
CREATE INDEX "supplier_rfq_responses_rfqId_idx" ON "supplier_rfq_responses"("rfqId");
CREATE INDEX "supplier_rfq_responses_vendorId_idx" ON "supplier_rfq_responses"("vendorId");

ALTER TABLE "supplier_rfqs" ADD CONSTRAINT "supplier_rfqs_quoteRequestId_fkey" FOREIGN KEY ("quoteRequestId") REFERENCES "quote_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "supplier_rfqs" ADD CONSTRAINT "supplier_rfqs_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "supplier_rfqs" ADD CONSTRAINT "supplier_rfqs_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "supplier_rfqs" ADD CONSTRAINT "supplier_rfqs_materialCode_fkey" FOREIGN KEY ("materialCode") REFERENCES "materials"("code") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "supplier_rfq_invitations" ADD CONSTRAINT "supplier_rfq_invitations_rfqId_fkey" FOREIGN KEY ("rfqId") REFERENCES "supplier_rfqs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "supplier_rfq_invitations" ADD CONSTRAINT "supplier_rfq_invitations_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "supplier_rfq_responses" ADD CONSTRAINT "supplier_rfq_responses_invitationId_fkey" FOREIGN KEY ("invitationId") REFERENCES "supplier_rfq_invitations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "supplier_rfq_responses" ADD CONSTRAINT "supplier_rfq_responses_rfqId_fkey" FOREIGN KEY ("rfqId") REFERENCES "supplier_rfqs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "supplier_rfq_responses" ADD CONSTRAINT "supplier_rfq_responses_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "supplier_rfq_responses" ADD CONSTRAINT "supplier_rfq_responses_approvedTierId_fkey" FOREIGN KEY ("approvedTierId") REFERENCES "vendor_price_tiers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
