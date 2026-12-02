-- Admin dieline management: one uploaded dieline per product, with a panel map.
-- No rows are seeded. Deploy before the code that writes the DIELINE_* audit rows.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DIELINE_UPLOADED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DIELINE_MAP_SAVED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'DIELINE_CONFIRMED';

CREATE TYPE "DielineStatus" AS ENUM ('DIELINE_PENDING', 'READY');

CREATE TABLE "dieline_assets" (
    "id" TEXT NOT NULL,
    "productType" TEXT NOT NULL,
    "status" "DielineStatus" NOT NULL DEFAULT 'DIELINE_PENDING',
    "fileName" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "fileBytes" BYTEA NOT NULL,
    "fileSha256" TEXT NOT NULL,
    "byteSize" INTEGER NOT NULL,
    "widthMm" DECIMAL(8,2) NOT NULL,
    "heightMm" DECIMAL(8,2) NOT NULL,
    "validation" JSONB NOT NULL,
    "panelMap" JSONB,
    "mapConfirmedAt" TIMESTAMP(3),
    "mapConfirmedBy" TEXT,
    "uploadedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dieline_assets_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "dieline_assets_product_check" CHECK ("productType" IN ('mailer_box','shipping_box','pizza_box','folding_carton','rigid_box')),
    CONSTRAINT "dieline_assets_format_check" CHECK ("format" IN ('svg','pdf','ai')),
    CONSTRAINT "dieline_assets_size_check" CHECK ("byteSize" > 0 AND "byteSize" <= 5242880),
    -- READY only with a confirmed map.
    CONSTRAINT "dieline_assets_ready_needs_map" CHECK ("status" <> 'READY' OR ("panelMap" IS NOT NULL AND "mapConfirmedAt" IS NOT NULL))
);

CREATE UNIQUE INDEX "dieline_assets_productType_key" ON "dieline_assets"("productType");
