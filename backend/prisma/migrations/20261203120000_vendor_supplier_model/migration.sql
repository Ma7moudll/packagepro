-- Batch T210m (roadmap step 1, T205m §5.3.1): the supplier
-- model extension — Vendor classification / status / monthly
-- capacity, the VendorCapability specialization mapping, the
-- VendorPriceTier per-supplier price list, and their audit
-- actions. Deploy order: run this migration BEFORE the code.
-- All changes are additive: existing vendor rows gain
-- classification NULL (unclassified until an admin sets it),
-- status 'pending', monthlyCapacity NULL; the two new tables
-- start empty. Nothing in this migration changes any price,
-- PO cost, or routing behaviour — the pricing engine and PO
-- costing read the price tiers only in roadmap steps 5–6.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'VENDOR_SUPPLIER_PROFILE_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'VENDOR_CAPABILITY_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'VENDOR_PRICE_TIER_CHANGED';

CREATE TYPE "VendorClassification" AS ENUM ('PRIMARY', 'SECONDARY', 'SPECIALIZED');

ALTER TABLE "vendors" ADD COLUMN "classification" "VendorClassification";
ALTER TABLE "vendors" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE "vendors" ADD COLUMN "monthlyCapacity" INTEGER;

CREATE TABLE "vendor_capabilities" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "productId" TEXT,
    "boxType" TEXT,
    "pricingFamily" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vendor_capabilities_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "vendor_price_tiers" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "productId" TEXT,
    "materialCode" TEXT,
    "minQuantity" INTEGER NOT NULL,
    "maxQuantity" INTEGER,
    "unitCost" DECIMAL(10,2) NOT NULL,
    "leadTimeDays" INTEGER,
    "validFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validUntil" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vendor_price_tiers_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "vendor_capabilities_vendorId_idx" ON "vendor_capabilities"("vendorId");
CREATE INDEX "vendor_capabilities_productId_idx" ON "vendor_capabilities"("productId");
CREATE INDEX "vendor_price_tiers_vendorId_idx" ON "vendor_price_tiers"("vendorId");
CREATE INDEX "vendor_price_tiers_productId_idx" ON "vendor_price_tiers"("productId");

ALTER TABLE "vendor_capabilities" ADD CONSTRAINT "vendor_capabilities_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "vendor_capabilities" ADD CONSTRAINT "vendor_capabilities_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "vendor_price_tiers" ADD CONSTRAINT "vendor_price_tiers_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "vendor_price_tiers" ADD CONSTRAINT "vendor_price_tiers_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "vendor_price_tiers" ADD CONSTRAINT "vendor_price_tiers_materialCode_fkey" FOREIGN KEY ("materialCode") REFERENCES "materials"("code") ON DELETE SET NULL ON UPDATE CASCADE;
