CREATE TYPE "ProductStatus" AS ENUM ('draft', 'ready_for_review', 'published', 'archived');
ALTER TABLE "products" ADD COLUMN "status" "ProductStatus" NOT NULL DEFAULT 'draft';
