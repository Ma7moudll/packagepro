-- Batch T81: the admin-controlled VAT setting — its audit
-- action and its singleton table. Deploy order: run this
-- migration BEFORE the code. The tax read path tolerates a
-- missing table (it falls back to the env rate), but writing
-- the setting or its TAX_SETTING_CHANGED audit row needs both
-- the table and the enum value.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'TAX_SETTING_CHANGED';

CREATE TABLE "tax_settings" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "ratePercent" DECIMAL(5,2) NOT NULL,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tax_settings_pkey" PRIMARY KEY ("id")
);
