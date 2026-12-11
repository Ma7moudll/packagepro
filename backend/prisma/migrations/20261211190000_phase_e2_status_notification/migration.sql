-- Phase E-2 (E2-DEC-01 Option A): dedicated delivery-state columns
-- for delivered/completed in-app notifications on Order, Phase D
-- pattern. Additive only; existing rows default not_sent and are
-- never silently resent.
ALTER TABLE "orders"
  ADD COLUMN "deliveredNotificationState" TEXT NOT NULL DEFAULT 'not_sent',
  ADD COLUMN "deliveredNotificationFailureCode" TEXT,
  ADD COLUMN "deliveredNotificationAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "deliveredNotificationLastAttemptAt" TIMESTAMP(3),
  ADD COLUMN "deliveredNotificationSentAt" TIMESTAMP(3),
  ADD COLUMN "completedNotificationState" TEXT NOT NULL DEFAULT 'not_sent',
  ADD COLUMN "completedNotificationFailureCode" TEXT,
  ADD COLUMN "completedNotificationAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "completedNotificationLastAttemptAt" TIMESTAMP(3),
  ADD COLUMN "completedNotificationSentAt" TIMESTAMP(3);
