-- Batch T209m: the admin shipping-rate setting — its audit
-- action and its singleton table. Deploy order: run this
-- migration BEFORE the code. The shipping read path tolerates
-- a missing table (it falls back to the built-in default
-- rates), but writing the setting or its
-- SHIPPING_RATE_SETTING_CHANGED audit row needs both the
-- table and the enum value.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SHIPPING_RATE_SETTING_CHANGED';

CREATE TABLE "shipping_rate_settings" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "bands" JSONB NOT NULL,
    "dimensionalDivisor" DECIMAL(10,2) NOT NULL,
    "surchargeThresholdKg" DECIMAL(10,2) NOT NULL,
    "surchargePerKgEgp" DECIMAL(10,2) NOT NULL,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shipping_rate_settings_pkey" PRIMARY KEY ("id")
);
