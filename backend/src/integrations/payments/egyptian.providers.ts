import { ERROR_REASONS } from '../../utils/error-reasons';
import {
  CreatePaymentRequest,
  PaymentProvider,
  PaymentProviderNotConfiguredError,
  PaymentProviderKey,
  ProviderPayment,
  ProviderPaymentStatus,
} from './payment-provider';
import { prisma } from '../../lib/prisma';
import { AuditAction } from '../../types';
import {
  AppError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../utils/errors';
import { getEffectiveBankTransferDetails } from '../../modules/settings/bank-transfer-settings.service';

/**
 * Registered-but-not-yet-integrated Egyptian payment providers.
 *
 * Each stub is the exact plug-in point for the real integration: replace the
 * throwing bodies with the provider's API calls once the merchant account and
 * credentials exist. The required env vars per provider are listed in
 * REQUIRED_ENV and documented in .env.example.
 *
 *   - fawry:          merchant account at fawry.com → FAWRY_MERCHANT_CODE,
 *                     FAWRY_SECURITY_KEY (+ FAWRY_BASE_URL for sandbox/prod).
 *   - instapay:       InstaPay business onboarding → INSTAPAY_MERCHANT_ID,
 *                     INSTAPAY_API_KEY.
 *   - vodafone_cash:  Vodafone Cash merchant wallet →
 *                     VODAFONE_CASH_MERCHANT_ID, VODAFONE_CASH_API_KEY.
 *   - bank_transfer:  no API keys needed — offline/manual flow (show bank
 *                     details, admin marks the payment captured after the
 *                     transfer arrives). Stubbed until the ops flow is
 *                     confirmed with the product owner.
 */
export const REQUIRED_ENV: Record<PaymentProviderKey, string[]> = {
  fawry: ['FAWRY_MERCHANT_CODE', 'FAWRY_SECURITY_KEY'],
  instapay: ['INSTAPAY_MERCHANT_ID', 'INSTAPAY_API_KEY'],
  vodafone_cash: ['VODAFONE_CASH_MERCHANT_ID', 'VODAFONE_CASH_API_KEY'],
  bank_transfer: ['BANK_TRANSFER_ACCOUNT_DETAILS'],
};

abstract class EgyptianProviderStub implements PaymentProvider {
  abstract readonly key: PaymentProviderKey;

  assertCheckoutAvailable(): void { this.fail(); }

  private fail(): never {
    throw new PaymentProviderNotConfiguredError(
      this.key,
      REQUIRED_ENV[this.key].filter((name) => !process.env[name])
    );
  }

  async createPayment(_data: CreatePaymentRequest): Promise<ProviderPayment> {
    return this.fail();
  }

  async getStatus(_providerRef: string): Promise<ProviderPaymentStatus> {
    return this.fail();
  }

  async refund(_providerRef: string, _amount?: number): Promise<void> {
    return this.fail();
  }
}

export class FawryPaymentProvider extends EgyptianProviderStub {
  readonly key = 'fawry' as const;
}

export class InstapayPaymentProvider extends EgyptianProviderStub {
  readonly key = 'instapay' as const;
}

export class VodafoneCashPaymentProvider extends EgyptianProviderStub {
  readonly key = 'vodafone_cash' as const;
}

/** Local PaymentStatus → the interface's ProviderPaymentStatus.
 *  'refunded' has no counterpart in the interface type; it maps to
 *  'canceled' (the payment is no longer valid), the closest value. */
function mapManualStatus(status: string): ProviderPaymentStatus {
  switch (status) {
    case 'captured':
      return 'succeeded';
    case 'failed':
      return 'failed';
    case 'refunded':
      return 'canceled';
    default:
      return 'pending';
  }
}

function manualMetadata(payment: { metadata: unknown }): { provider?: string; providerRef?: string } {
  return (payment.metadata ?? {}) as { provider?: string; providerRef?: string };
}

/**
 * Batch T73 — the manual bank-transfer provider, implemented at
 * the seam the stub reserved. There is no processor API: checkout
 * availability is exactly "the effective transfer details
 * exist" — since T98 the admin-saved BankTransferSetting
 * text, with the BANK_TRANSFER_ACCOUNT_DETAILS env text as
 * its fallback. createPayment persists
 * the local Payment row as pending (the interface's contract) with a deterministic
 * reference, bank-transfer-<orderId>, so a retried dispatch
 * returns the same reference and the upsert's empty update can
 * never reset a captured payment back to pending. The transfer
 * itself happens outside the system; an admin confirms capture
 * through confirmBankTransferPayment (wired to
 * POST /admin/payments/:orderId/confirm). refund() only records
 * the refund on the row — the money movement is a real-world
 * transfer the business makes; the code cannot move it.
 */
export class BankTransferPaymentProvider implements PaymentProvider {
  readonly key = 'bank_transfer' as const;

  // Batch T98: availability is now "the effective details
  // exist" — the admin-saved text first, the env text as
  // the fallback. When neither exists the assert refuses
  // with a coded AppError the frontend maps to a clear
  // bilingual message (PAYMENT_METHOD_UNAVAILABLE in the
  // client's table) — never a placeholder. (The stub
  // providers above keep PaymentProviderNotConfiguredError;
  // this provider's missing piece is content, not config.)
  async assertCheckoutAvailable(): Promise<void> {
    if (!(await getEffectiveBankTransferDetails())) {
      throw new AppError(
        409,
        'Bank transfer is not available: no transfer details are configured',
        'PAYMENT_METHOD_UNAVAILABLE',
        undefined,
        ERROR_REASONS.PAYMENT_METHOD_UNAVAILABLE,
      );
    }
  }

  async createPayment(data: CreatePaymentRequest): Promise<ProviderPayment> {
    await this.assertCheckoutAvailable();
    const instructions = await getEffectiveBankTransferDetails();
    const providerRef = `bank-transfer-${data.orderId}`;
    await prisma.payment.upsert({
      where: { orderId: data.orderId },
      update: {},
      create: {
        orderId: data.orderId,
        amount: data.amount,
        currency: data.currency,
        status: 'pending',
        metadata: {
          provider: this.key,
          providerRef,
          instructions,
        },
      },
    });
    return { providerRef };
  }

  async recoverPayment(orderId: string) {
    const payment = await prisma.payment.findUnique({ where: { orderId } });
    if (!payment || manualMetadata(payment).provider !== this.key) return null;
    return {
      providerRef: manualMetadata(payment).providerRef ?? `bank-transfer-${orderId}`,
      status: mapManualStatus(payment.status),
    };
  }

  async getStatus(providerRef: string): Promise<ProviderPaymentStatus> {
    const orderId = providerRef.replace(/^bank-transfer-/, '');
    const payment = await prisma.payment.findUnique({ where: { orderId } });
    if (!payment || manualMetadata(payment).provider !== this.key) {
      throw new NotFoundError('Payment');
    }
    return mapManualStatus(payment.status);
  }

  async refund(providerRef: string, amount?: number): Promise<void> {
    const orderId = providerRef.replace(/^bank-transfer-/, '');
    const payment = await prisma.payment.findUnique({ where: { orderId } });
    if (!payment || manualMetadata(payment).provider !== this.key) {
      throw new NotFoundError('Payment');
    }
    if (payment.status === 'refunded') return;
    if (payment.status !== 'captured') {
      throw new ValidationError('Only a captured bank-transfer payment can be refunded');
    }
    await prisma.payment.update({
      where: { orderId },
      data: {
        status: 'refunded',
        refundedAt: new Date(),
        refundAmount: amount ?? payment.amount,
      },
    });
  }
}

/**
 * Admin confirmation for a manual payment: the transfer has
 * arrived, so the row is marked captured. Refuses when the row is
 * not a bank-transfer payment, when it is in a terminal state
 * other than captured, or when the paid amount does not equal
 * the order total (a mismatch is a human problem — it is never
 * silently captured). Confirming an already-captured payment is
 * an idempotent no-op. The ORDER is not touched: it stays
 * pending_review until the normal admin order flow moves it.
 */
export async function confirmBankTransferPayment(orderId: string, actorUserId: string) {
  if (!actorUserId) throw new ValidationError('A confirming admin is required');
  const payment = await prisma.payment.findUnique({ where: { orderId } });
  if (!payment) throw new NotFoundError('Payment');
  if (manualMetadata(payment).provider !== 'bank_transfer') {
    throw new ValidationError('Payment is not a bank-transfer payment');
  }
  if (payment.status === 'captured') return payment;
  if (payment.status !== 'pending') {
    throw new ConflictError(`Payment is ${payment.status} and cannot be captured`, ERROR_REASONS.PAYMENT_NOT_CAPTURABLE);
  }
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) throw new NotFoundError('Order');
  if (Number(payment.amount) !== Number(order.total)) {
    throw new ConflictError(
      `Payment amount ${payment.amount} does not match the order total ${order.total}; resolve the mismatch before confirming`, ERROR_REASONS.PAYMENT_AMOUNT_MISMATCH
    );
  }
  // Batch T77: the capture and its PAYMENT_CONFIRMED audit row are
  // ONE transaction. If the audit insert fails (for example the
  // enum value is not migrated yet) the capture rolls back and the
  // confirm fails: a captured payment never exists without its
  // audit row. The update is conditional on 'pending', so a
  // concurrent confirm that already captured it makes this one an
  // idempotent no-op that writes no second audit row.
  return prisma.$transaction(async (tx) => {
    const moved = await tx.payment.updateMany({
      where: { orderId, status: 'pending' },
      data: { status: 'captured', capturedAt: new Date() },
    });
    const current = await tx.payment.findUnique({ where: { orderId } });
    if (!current) throw new NotFoundError('Payment');
    if (moved.count === 0) {
      if (current.status === 'captured') return current;
      throw new ConflictError(`Payment is ${current.status} and cannot be captured`, ERROR_REASONS.PAYMENT_NOT_CAPTURABLE);
    }
    await tx.auditLog.create({
      data: {
        userId: actorUserId,
        action: AuditAction.PAYMENT_CONFIRMED,
        resource: `order:${orderId}`,
        details: {
          amount: Number(payment.amount),
          currency: payment.currency,
          provider: 'bank_transfer',
          providerRef: manualMetadata(payment).providerRef ?? null,
        },
        ipAddress: 'unknown',
        userAgent: 'unknown',
        success: true,
      },
    });
    return current;
  });
}

/**
 * Batch T77: the admin pending-transfers list — manual payments
 * still awaiting confirmation, oldest first, joined to their
 * orders. Only the public fields an admin needs to match a bank
 * credit to an order are returned; other providers' payments
 * are never included (the filter is the metadata marker, in
 * code, because metadata is a Json column).
 */
const PENDING_TRANSFERS_LIMIT = 200;

export async function listPendingBankTransfers() {
  const payments = await prisma.payment.findMany({
    // Filtered in the query (the metadata marker) and bounded, so a
    // large pending backlog of other providers cannot starve the list.
    where: { status: 'pending', metadata: { path: ['provider'], equals: 'bank_transfer' } },
    take: PENDING_TRANSFERS_LIMIT,
    include: {
      order: {
        select: {
          id: true,
          orderNumber: true,
          total: true,
          customer: {
            select: {
              user: { select: { firstName: true, lastName: true, email: true } },
            },
          },
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });
  return payments
    .filter((payment) => manualMetadata(payment).provider === 'bank_transfer')
    .map((payment) => ({
      orderId: payment.orderId,
      orderNumber: payment.order.orderNumber,
      customerName:
        [payment.order.customer.user.firstName, payment.order.customer.user.lastName]
          .filter(Boolean)
          .join(' ') || payment.order.customer.user.email,
      amount: Number(payment.amount),
      currency: payment.currency,
      orderTotal: Number(payment.order.total),
      createdAt: payment.createdAt,
      reference: manualMetadata(payment).providerRef ?? `bank-transfer-${payment.orderId}`,
    }));
}
