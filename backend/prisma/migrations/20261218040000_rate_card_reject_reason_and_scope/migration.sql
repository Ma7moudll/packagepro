-- Phase 1 remediation: reject-reason persistence + exact-match pricing scope.
-- File only; not applied to any database without separate approval.
ALTER TABLE "rate_cards" ADD COLUMN "minQuantity" INTEGER;
ALTER TABLE "rate_cards" ADD COLUMN "maxQuantity" INTEGER;
ALTER TABLE "rate_cards" ADD COLUMN "variantId" TEXT;
ALTER TABLE "rate_cards" ADD COLUMN "sizeCode" TEXT;
ALTER TABLE "rate_cards" ADD COLUMN "rejectReason" TEXT;
ALTER TABLE "rate_cards" ADD COLUMN "rejectedById" TEXT;
ALTER TABLE "rate_cards" ADD COLUMN "rejectedAt" TIMESTAMP(3);
