-- R19 Settlement Payout Contract v1.0 phase 1: snapshot, fencing, states.
-- No real payout is activated; existing rows keep their status and values.
ALTER TYPE "SettlementStatus" ADD VALUE IF NOT EXISTS 'failed_retryable';
ALTER TYPE "SettlementStatus" ADD VALUE IF NOT EXISTS 'failed_final';
ALTER TYPE "SettlementStatus" ADD VALUE IF NOT EXISTS 'unknown';
ALTER TABLE "settlements" ADD COLUMN "payoutIdempotencyKey" TEXT;
ALTER TABLE "settlements" ADD COLUMN "payoutSnapshot" JSONB;
ALTER TABLE "settlements" ADD COLUMN "payoutAttempt" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "settlements" ADD COLUMN "payoutFencingToken" TEXT;
ALTER TABLE "settlements" ADD COLUMN "payoutReference" TEXT;
CREATE UNIQUE INDEX "settlements_payoutIdempotencyKey_key" ON "settlements"("payoutIdempotencyKey");
CREATE UNIQUE INDEX "settlements_payoutReference_key" ON "settlements"("payoutReference");
