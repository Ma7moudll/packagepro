-- Mission Stage 4.1 — payment terms on the quote.
--
-- The quote gains the payment terms the customer sees before
-- accepting: a deposit amount computed ONCE at composition
-- (Prisma.Decimal, half-up to 2dp, from the stored total), its
-- numeric basis, an optional free-text note (never the sole
-- content of the terms — the service requires a numeric basis),
-- and the composing admin's id (the terms' author of record).
-- At acceptance the terms are copied into order_payment_terms
-- inside the acceptance transaction; nothing in this file
-- touches that table or any earlier migration.
--
-- All five columns are NULLABLE adds: every existing quote row
-- reads NULL = "no terms", so in-flight ISSUED quotes keep
-- byte-identical behaviour (their acceptance creates no terms
-- row). No backfill, no rewrite of any existing row.
--
-- CHECK constraints are added ONLY on the new quotes columns
-- (all-NULL for every pre-existing row, so they cannot be
-- violated by legacy data). CHECKs on the PRE-EXISTING money
-- columns (order_payment_records.amount,
-- order_payment_terms."depositRequired") were evaluated and
-- deliberately NOT added in this migration: a CHECK validates
-- every existing row at creation time, and a representative
-- legacy row with a negative ledger amount (creatable today by
-- a hand-written SQL insert — the service rejects it, the
-- schema does not) makes that ALTER fail. Verified against a
-- local PostgreSQL with synthetic data — see the Stage 4.1
-- report. Recommendation: clean any such rows first, then add
-- those CHECKs in a separate migration.
--
-- One new audit action records a REJECTED attempt to edit
-- agreement-frozen terms on a quote-sourced order (Stage 4.1
-- D5 as modified: those terms froze permanently at acceptance).

ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'ORDER_PAYMENT_TERMS_EDIT_REJECTED';

ALTER TABLE "quotes" ADD COLUMN "depositRequired" DECIMAL(12,2);
ALTER TABLE "quotes" ADD COLUMN "depositBasis" TEXT;
ALTER TABLE "quotes" ADD COLUMN "depositPercent" DECIMAL(6,4);
ALTER TABLE "quotes" ADD COLUMN "paymentTermsNote" TEXT;
ALTER TABLE "quotes" ADD COLUMN "paymentTermsSetById" TEXT;
ALTER TABLE "quotes" ADD COLUMN "paymentTermsContractVersion" INTEGER;

ALTER TABLE "quotes" ADD CONSTRAINT "quotes_depositRequired_nonnegative"
  CHECK ("depositRequired" IS NULL OR "depositRequired" >= 0);
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_depositPercent_range"
  CHECK ("depositPercent" IS NULL OR ("depositPercent" > 0 AND "depositPercent" <= 1));
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_depositBasis_known"
  CHECK ("depositBasis" IS NULL OR "depositBasis" IN ('percent_of_total', 'fixed_amount'));
