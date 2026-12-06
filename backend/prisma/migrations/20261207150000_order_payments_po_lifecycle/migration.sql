-- Mission Stage 4: customer payments & deposits (4A) + the
-- supplier purchase-order lifecycle (4B). Deploy order: run this
-- migration BEFORE the code. All changes are additive:
--   * order_payment_terms: the per-agreement deposit terms of one
--     order (depositRequired is an agreed AMOUNT, set by an admin
--     on the order — never a global percentage).
--   * order_payment_records: the append-only payment ledger. The
--     pre-existing payments row is one checkout/provider attempt
--     per order and cannot carry a deposit + instalments history.
--     reference is globally unique and providerTransactionId is
--     unique when present, so the same payment can never be
--     recorded twice at the data layer.
--   * purchase_orders gains the supplier-cost snapshot columns
--     (copied values from the Stage-3 engine evaluation at
--     creation) and the lifecycle timestamp/reason columns for
--     the draft -> sent -> confirmed/rejected/cancelled cycle.
--     status stays TEXT (service-validated, as before).
--   * A PARTIAL unique index (migration-only; Prisma cannot
--     express it) guarantees at most one LIVE purchase order per
--     (order, product group): rows in 'rejected'/'cancelled' do
--     not block the reassignment PO. PRE-DEPLOYMENT CHECK: if a
--     real database already holds two live POs for one
--     (orderId, productType) pair, CREATE UNIQUE INDEX will fail
--     — reconcile those rows by hand before applying.
--   * Nine audit actions for the new transitions.
-- Nothing in this migration changes any existing price, quote,
-- order, payment, or PO row. It has NOT been applied to any
-- database in the authoring environment and is unverified
-- against a real PostgreSQL (see STAGE4-REPORT.md).
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'ORDER_PAYMENT_TERMS_SET';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'ORDER_PAYMENT_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'ORDER_PAYMENT_REVERSED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'ORDER_PAYMENT_REFUND_RECORDED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PO_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PO_SENT_TO_VENDOR';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PO_CONFIRMED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PO_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PO_CANCELLED';

CREATE TYPE "OrderPaymentRecordKind" AS ENUM ('collection', 'reversal', 'refund');

CREATE TABLE "order_payment_terms" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "depositRequired" DECIMAL(12,2) NOT NULL,
    "depositBasis" TEXT NOT NULL,
    "depositPercent" DECIMAL(6,4),
    "currency" TEXT NOT NULL DEFAULT 'EGP',
    "setById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "order_payment_terms_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "order_payment_records" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "kind" "OrderPaymentRecordKind" NOT NULL DEFAULT 'collection',
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'EGP',
    "method" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "providerTransactionId" TEXT,
    "proofReference" TEXT,
    "note" TEXT,
    "reversesRecordId" TEXT,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_payment_records_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "order_payment_terms_orderId_key" ON "order_payment_terms"("orderId");
CREATE UNIQUE INDEX "order_payment_records_reference_key" ON "order_payment_records"("reference");
CREATE UNIQUE INDEX "order_payment_records_providerTransactionId_key" ON "order_payment_records"("providerTransactionId");
CREATE INDEX "order_payment_records_orderId_idx" ON "order_payment_records"("orderId");
CREATE INDEX "order_payment_records_kind_idx" ON "order_payment_records"("kind");

ALTER TABLE "order_payment_terms" ADD CONSTRAINT "order_payment_terms_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "order_payment_records" ADD CONSTRAINT "order_payment_records_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "order_payment_records" ADD CONSTRAINT "order_payment_records_reversesRecordId_fkey" FOREIGN KEY ("reversesRecordId") REFERENCES "order_payment_records"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "purchase_orders" ADD COLUMN "costTierId" TEXT;
ALTER TABLE "purchase_orders" ADD COLUMN "costSpec" JSONB;
ALTER TABLE "purchase_orders" ADD COLUMN "costCapturedAt" TIMESTAMP(3);
ALTER TABLE "purchase_orders" ADD COLUMN "sentAt" TIMESTAMP(3);
ALTER TABLE "purchase_orders" ADD COLUMN "rejectedAt" TIMESTAMP(3);
ALTER TABLE "purchase_orders" ADD COLUMN "rejectionReason" TEXT;
ALTER TABLE "purchase_orders" ADD COLUMN "cancelledAt" TIMESTAMP(3);
ALTER TABLE "purchase_orders" ADD COLUMN "cancellationReason" TEXT;

-- At most one LIVE purchase order per (order, product group).
-- 'draft' rows are included: a prepared-but-unsent PO is still
-- the live commitment slot for its group.
CREATE UNIQUE INDEX "purchase_orders_live_commitment_key"
    ON "purchase_orders" ("orderId", "productType")
    WHERE "status" IN ('draft', 'pending', 'confirmed') AND "productType" IS NOT NULL;
