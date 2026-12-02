-- Batch T101: the admin-edited footer contact block — its
-- audit action and its singleton table. Deploy this
-- migration before the code that writes
-- SITE_CONTACT_CHANGED rows (the audit service swallows
-- write failures, so running the code first degrades to
-- no-audit rather than an error).
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SITE_CONTACT_CHANGED';

CREATE TABLE "site_contact_settings" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "phone" TEXT,
    "email" TEXT,
    "addressEn" TEXT,
    "addressAr" TEXT,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "site_contact_settings_pkey" PRIMARY KEY ("id")
);
