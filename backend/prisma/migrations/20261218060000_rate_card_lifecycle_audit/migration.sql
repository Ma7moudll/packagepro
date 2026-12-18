-- P1A-2 Phase A: withdrawn lifecycle state + rate-card audit action.
-- File only; not applied to any database without separate approval.
ALTER TYPE "RateCardStatus" ADD VALUE IF NOT EXISTS 'withdrawn';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'RATE_CARD_CHANGED';
