-- Phase D (DEC-5 + DEC-6, approved 2026-12-11): per-record
-- notification delivery state (approval pattern) and POST /orders
-- idempotency. Additive only; existing rows default to not_sent.
-- The known order_approval_tokens ON UPDATE drift is deliberately
-- NOT part of this migration.

-- AlterEnum
ALTER TYPE "AuditAction" ADD VALUE 'NOTIFICATION_RESENT';

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "createdNotificationAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "createdNotificationFailureCode" TEXT,
ADD COLUMN     "createdNotificationLastAttemptAt" TIMESTAMP(3),
ADD COLUMN     "createdNotificationSentAt" TIMESTAMP(3),
ADD COLUMN     "createdNotificationState" TEXT NOT NULL DEFAULT 'not_sent';

-- AlterTable
ALTER TABLE "purchase_orders" ADD COLUMN     "notificationAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "notificationFailureCode" TEXT,
ADD COLUMN     "notificationLastAttemptAt" TIMESTAMP(3),
ADD COLUMN     "notificationSentAt" TIMESTAMP(3),
ADD COLUMN     "notificationState" TEXT NOT NULL DEFAULT 'not_sent';

-- AlterTable
ALTER TABLE "shipments" ADD COLUMN     "customerNotificationAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "customerNotificationFailureCode" TEXT,
ADD COLUMN     "customerNotificationLastAttemptAt" TIMESTAMP(3),
ADD COLUMN     "customerNotificationSentAt" TIMESTAMP(3),
ADD COLUMN     "customerNotificationState" TEXT NOT NULL DEFAULT 'not_sent',
ADD COLUMN     "vendorNotificationAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "vendorNotificationFailureCode" TEXT,
ADD COLUMN     "vendorNotificationLastAttemptAt" TIMESTAMP(3),
ADD COLUMN     "vendorNotificationSentAt" TIMESTAMP(3),
ADD COLUMN     "vendorNotificationState" TEXT NOT NULL DEFAULT 'not_sent';

-- CreateTable
CREATE TABLE "order_idempotency_keys" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_idempotency_keys_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "order_idempotency_keys_orderId_key" ON "order_idempotency_keys"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "order_idempotency_keys_customerId_key_key" ON "order_idempotency_keys"("customerId", "key");

-- AddForeignKey
ALTER TABLE "order_idempotency_keys" ADD CONSTRAINT "order_idempotency_keys_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
