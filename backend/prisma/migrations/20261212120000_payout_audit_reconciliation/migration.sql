-- R20-B caveat closure: append-only financial audit + two-step reconciliation.
CREATE TABLE "payout_operation_audit" (
  "id" TEXT NOT NULL,
  "operationId" TEXT,
  "actorId" TEXT NOT NULL,
  "event" TEXT NOT NULL,
  "details" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payout_operation_audit_pkey" PRIMARY KEY ("id")
);
CREATE OR REPLACE FUNCTION "guard_payout_audit_append_only"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'payout audit is append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "payout_operation_audit_append_only"
  BEFORE UPDATE OR DELETE ON "payout_operation_audit"
  FOR EACH ROW EXECUTE FUNCTION "guard_payout_audit_append_only"();
ALTER TABLE "settlement_payout_operations"
  ADD COLUMN "reconciliationReviewerId" TEXT,
  ADD COLUMN "reconciliationOutcome" TEXT,
  ADD COLUMN "reconciliationEvidence" TEXT,
  ADD COLUMN "reconciliationApproverId" TEXT;
