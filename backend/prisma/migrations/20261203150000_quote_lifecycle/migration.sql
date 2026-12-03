-- Batch T211m (roadmap step 2, T205m §5.3.2): the managed-
-- sourcing quote lifecycle — QuoteRequest (G1 structured capture
-- linked to the configuration, G2 persistence) and Quote (G6
-- margin composition, G7 issue / validity / acceptance), plus
-- their audit actions. Deploy order: run this migration BEFORE
-- the code. All changes are additive: two new tables that start
-- empty and eight new audit-action values. Nothing in this
-- migration changes any price, gate, or cart/order behaviour —
-- an accepted quote records the acceptance only; converting it
-- into an order is roadmap step 4.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'QUOTE_REQUEST_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'QUOTE_REQUEST_REVIEW_STARTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'QUOTE_REQUEST_NOTES_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'QUOTE_COMPOSED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'QUOTE_ISSUED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'QUOTE_ACCEPTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'QUOTE_DECLINED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'QUOTE_EXPIRED';

CREATE TYPE "QuoteRequestStatus" AS ENUM ('REQUESTED', 'IN_REVIEW', 'SOURCING', 'QUOTED', 'ACCEPTED', 'DECLINED', 'EXPIRED');

CREATE TYPE "QuoteStatus" AS ENUM ('DRAFT', 'ISSUED', 'ACCEPTED', 'DECLINED', 'EXPIRED');

CREATE TABLE "quote_requests" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "customerId" TEXT,
    "productId" TEXT,
    "productSlug" TEXT,
    "designId" TEXT,
    "sessionId" TEXT,
    "quantity" INTEGER NOT NULL,
    "configuration" JSONB NOT NULL,
    "note" TEXT,
    "status" "QuoteRequestStatus" NOT NULL DEFAULT 'REQUESTED',
    "internalNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quote_requests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "quotes" (
    "id" TEXT NOT NULL,
    "quoteRequestId" TEXT NOT NULL,
    "lineItems" JSONB NOT NULL,
    "marginRate" DECIMAL(6,4) NOT NULL,
    "subtotal" DECIMAL(12,2) NOT NULL,
    "marginAmount" DECIMAL(12,2) NOT NULL,
    "unitPrice" DECIMAL(12,2) NOT NULL,
    "totalPrice" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'EGP',
    "validUntil" TIMESTAMP(3) NOT NULL,
    "status" "QuoteStatus" NOT NULL DEFAULT 'DRAFT',
    "issuedAt" TIMESTAMP(3),
    "respondedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quotes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "quote_requests_userId_idx" ON "quote_requests"("userId");
CREATE INDEX "quote_requests_status_idx" ON "quote_requests"("status");
CREATE INDEX "quote_requests_createdAt_idx" ON "quote_requests"("createdAt");
CREATE INDEX "quotes_quoteRequestId_idx" ON "quotes"("quoteRequestId");
CREATE INDEX "quotes_status_idx" ON "quotes"("status");

ALTER TABLE "quote_requests" ADD CONSTRAINT "quote_requests_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "quote_requests" ADD CONSTRAINT "quote_requests_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "quote_requests" ADD CONSTRAINT "quote_requests_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "quote_requests" ADD CONSTRAINT "quote_requests_designId_fkey" FOREIGN KEY ("designId") REFERENCES "designs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_quoteRequestId_fkey" FOREIGN KEY ("quoteRequestId") REFERENCES "quote_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
