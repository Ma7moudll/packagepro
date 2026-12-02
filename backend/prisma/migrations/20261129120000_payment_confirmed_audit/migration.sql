-- Batch T77: allow the audit log to record manual-payment
-- confirmations (T73's admin confirm path writes one row per
-- actual capture transition).
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PAYMENT_CONFIRMED';
