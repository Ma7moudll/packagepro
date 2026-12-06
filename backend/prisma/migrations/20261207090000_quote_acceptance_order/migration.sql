-- Mission Stage 2 (roadmap step 4, G8): accepting a managed-
-- sourcing quote creates a real order. Deploy order: run this
-- migration BEFORE the code. All changes are additive except one
-- widening: orders."shippingAddress" / "shippingName" /
-- "shippingPhone" drop NOT NULL because a quote-sourced order is
-- created at acceptance time, before any delivery address exists
-- in the quote flow (checkout orders still always write all
-- three; no existing row changes). The new snapshot table starts
-- empty. Nothing in this migration changes any price, gate, or
-- cart behaviour.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'ORDER_CREATED_FROM_QUOTE';

-- CreateTable
CREATE TABLE "order_quote_snapshots" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_quote_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "order_quote_snapshots_orderId_key" ON "order_quote_snapshots"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "order_quote_snapshots_quoteId_key" ON "order_quote_snapshots"("quoteId");

-- AddForeignKey
ALTER TABLE "order_quote_snapshots" ADD CONSTRAINT "order_quote_snapshots_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_quote_snapshots" ADD CONSTRAINT "order_quote_snapshots_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN "quoteId" TEXT,
ALTER COLUMN "shippingAddress" DROP NOT NULL,
ALTER COLUMN "shippingName" DROP NOT NULL,
ALTER COLUMN "shippingPhone" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "orders_quoteId_key" ON "orders"("quoteId");

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "quotes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
