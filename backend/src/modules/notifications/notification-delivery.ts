/**
 * Phase D (DEC-5, approved 2026-12-11): per-record notification
 * delivery state, following the approval delivery-state pattern
 * (approval.service.ts). The database row is the authoritative
 * record; there is no Redis dependency and no generic outbox.
 *
 * States: not_sent → sending → sent | failed. A conditional claim
 * (updateMany on the current state) admits exactly one active
 * attempt, so concurrent administrative resends cannot both send.
 * A stale 'sending' claim (process died mid-attempt) becomes
 * reclaimable after STALE_CLAIM_MS. Provider failure is recorded
 * with a safe structured code and returned as a typed status —
 * it never throws into the committed business operation.
 * Delivery semantics are at-least-once/best-effort: a provider
 * timeout after possible acceptance is recorded as failed and a
 * resend may duplicate; exactly-once email is not claimed.
 */

export type NotificationState = 'not_sent' | 'sending' | 'sent' | 'failed';

export interface NotificationStatus {
  state: NotificationState;
  failureCode?: string;
}

export interface DeliveryColumns {
  state: string;
  failureCode: string;
  attempts: string;
  lastAttemptAt: string;
  sentAt: string;
}

export const STALE_CLAIM_MS = 15 * 60 * 1000;

interface DeliveryDelegate {
  updateMany(args: any): Promise<{ count: number }>;
  findUnique(args: any): Promise<any>;
}

function safeFailureCode(error: unknown): string {
  const code = (error as { code?: unknown })?.code;
  if (code === 'ETIMEDOUT' || code === 'ESOCKETTIMEDOUT' || code === 'ECONNABORTED') {
    return 'DELIVERY_TIMEOUT';
  }
  return 'DELIVERY_FAILED';
}

/**
 * Claim and run one notification attempt against a business row.
 * Returns the resulting typed status; provider failure is a
 * recorded 'failed' state, never an exception. If another attempt
 * already holds the claim (or the notification is sent), the
 * current persisted state is returned without sending.
 */
export async function attemptNotification(
  delegate: DeliveryDelegate,
  id: string,
  cols: DeliveryColumns,
  send: () => Promise<void>,
): Promise<NotificationStatus> {
  const now = new Date();
  const staleBefore = new Date(now.getTime() - STALE_CLAIM_MS);
  const claim = await delegate.updateMany({
    where: {
      id,
      OR: [
        { [cols.state]: { in: ['not_sent', 'failed'] } },
        { [cols.state]: 'sending', [cols.lastAttemptAt]: { lt: staleBefore } },
      ],
    },
    data: {
      [cols.state]: 'sending',
      [cols.attempts]: { increment: 1 },
      [cols.lastAttemptAt]: now,
    },
  });
  if (claim.count !== 1) {
    const row = await delegate.findUnique({ where: { id } });
    if (!row) return { state: 'failed', failureCode: 'RECORD_MISSING' };
    const state = row[cols.state] as NotificationState;
    return state === 'failed'
      ? { state, failureCode: row[cols.failureCode] ?? 'DELIVERY_FAILED' }
      : { state };
  }
  try {
    await send();
  } catch (error) {
    const failureCode = safeFailureCode(error);
    await delegate.updateMany({
      where: { id, [cols.state]: 'sending' },
      data: { [cols.state]: 'failed', [cols.failureCode]: failureCode },
    });
    return { state: 'failed', failureCode };
  }
  await delegate.updateMany({
    where: { id, [cols.state]: 'sending' },
    data: {
      [cols.state]: 'sent',
      [cols.failureCode]: null,
      [cols.sentAt]: new Date(),
    },
  });
  return { state: 'sent' };
}

/** Read the persisted typed status without attempting delivery. */
export async function readNotificationStatus(
  delegate: DeliveryDelegate,
  id: string,
  cols: DeliveryColumns,
): Promise<NotificationStatus> {
  const row = await delegate.findUnique({ where: { id } });
  if (!row) return { state: 'failed', failureCode: 'RECORD_MISSING' };
  const state = row[cols.state] as NotificationState;
  return state === 'failed'
    ? { state, failureCode: row[cols.failureCode] ?? 'DELIVERY_FAILED' }
    : { state };
}
