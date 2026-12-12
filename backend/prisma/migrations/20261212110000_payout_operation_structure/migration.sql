-- R20-B phase 1: structure only. New empty tables; no existing financial
-- table, record or behaviour changes.
CREATE TABLE "beneficiary_references" (
  "id" TEXT NOT NULL,
  "settlementId" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'registered',
  "registeredById" TEXT NOT NULL,
  "approvedById" TEXT,
  "rejectionReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "beneficiary_references_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "beneficiary_references_status_check" CHECK ("status" IN ('registered','approved','rejected','revoked')),
  CONSTRAINT "beneficiary_references_separation_check" CHECK ("approvedById" IS NULL OR "approvedById" <> "registeredById")
);
CREATE UNIQUE INDEX "beneficiary_references_id_settlementId_status_key" ON "beneficiary_references"("id", "settlementId", "status");
ALTER TABLE "beneficiary_references" ADD CONSTRAINT "beneficiary_references_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "settlements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "settlement_payout_operations" (
  "id" TEXT NOT NULL,
  "settlementId" TEXT NOT NULL,
  "beneficiaryReferenceId" TEXT NOT NULL,
  "beneficiaryStatus" TEXT NOT NULL DEFAULT 'approved',
  "initiatingActorId" TEXT NOT NULL,
  "snapshot" JSONB NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "currency" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'created',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "settlement_payout_operations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "settlement_payout_operations_beneficiary_status_check" CHECK ("beneficiaryStatus" = 'approved')
);
CREATE UNIQUE INDEX "settlement_payout_operations_settlementId_key" ON "settlement_payout_operations"("settlementId");
CREATE UNIQUE INDEX "settlement_payout_operations_idempotencyKey_key" ON "settlement_payout_operations"("idempotencyKey");
ALTER TABLE "settlement_payout_operations" ADD CONSTRAINT "settlement_payout_operations_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "settlements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Composite FK: operation may only reference an APPROVED beneficiary
-- reference of the SAME settlement; while linked, that reference cannot
-- change status to rejected/revoked or be deleted.
ALTER TABLE "settlement_payout_operations" ADD CONSTRAINT "settlement_payout_operations_beneficiary_composite_fkey"
  FOREIGN KEY ("beneficiaryReferenceId", "settlementId", "beneficiaryStatus")
  REFERENCES "beneficiary_references"("id", "settlementId", "status")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE TABLE "settlement_payout_attempts" (
  "id" TEXT NOT NULL,
  "operationId" TEXT NOT NULL,
  "attemptNumber" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ready',
  "fencingToken" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "settlement_payout_attempts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "settlement_payout_attempts_operationId_attemptNumber_key" ON "settlement_payout_attempts"("operationId", "attemptNumber");
CREATE UNIQUE INDEX "settlement_payout_attempts_one_active_key" ON "settlement_payout_attempts"("operationId") WHERE "status" IN ('ready','reserved','sending');
ALTER TABLE "settlement_payout_attempts" ADD CONSTRAINT "settlement_payout_attempts_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "settlement_payout_operations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "settlement_payout_outbox" (
  "id" TEXT NOT NULL,
  "attemptId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "settlement_payout_outbox_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "settlement_payout_outbox_attemptId_key" ON "settlement_payout_outbox"("attemptId");
ALTER TABLE "settlement_payout_outbox" ADD CONSTRAINT "settlement_payout_outbox_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "settlement_payout_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Frozen-field guard: only frozen columns are protected; operational
-- status and timestamps remain updatable.
CREATE OR REPLACE FUNCTION "guard_payout_operation_frozen_fields"() RETURNS trigger AS $$
BEGIN
  IF NEW."settlementId" <> OLD."settlementId"
     OR NEW."beneficiaryReferenceId" <> OLD."beneficiaryReferenceId"
     OR NEW."beneficiaryStatus" <> OLD."beneficiaryStatus"
     OR NEW."initiatingActorId" <> OLD."initiatingActorId"
     OR NEW."snapshot" <> OLD."snapshot"
     OR NEW."amount" <> OLD."amount"
     OR NEW."currency" <> OLD."currency"
     OR NEW."idempotencyKey" <> OLD."idempotencyKey" THEN
    RAISE EXCEPTION 'payout operation frozen fields are immutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "settlement_payout_operations_frozen_guard"
  BEFORE UPDATE ON "settlement_payout_operations"
  FOR EACH ROW EXECUTE FUNCTION "guard_payout_operation_frozen_fields"();
