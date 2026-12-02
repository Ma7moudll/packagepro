-- Batch T99: the shipping VAT switch on the TaxSetting singleton.
-- Default false preserves the pre-T99 behaviour exactly (shipping
-- carries no VAT) until an admin turns the switch on.
ALTER TABLE "tax_settings" ADD COLUMN "taxShipping" BOOLEAN NOT NULL DEFAULT false;
