-- Batch T98: the admin-edited bank-transfer details: its
-- audit action and its singleton table. Deploy order: run this
-- migration BEFORE the code. The details read tolerates a
-- missing table (it falls back to the env text), but saving the
-- details or their BANK_TRANSFER_DETAILS_CHANGED audit row needs
-- the table and the enum value.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'BANK_TRANSFER_DETAILS_CHANGED';

CREATE TABLE "bank_transfer_settings" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "details" TEXT,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bank_transfer_settings_pkey" PRIMARY KEY ("id")
);
