import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { AuditAction } from '../../types';
import { ERROR_REASONS } from '../../utils/error-reasons';
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../utils/errors';
import { UserRole } from '../../types';

/**
 * Mission Stage 4 (4A) — customer payments & deposits.
 *
 * The pre-existing Payment row is the checkout/provider attempt:
 * ONE row per order, created by a provider's createPayment and
 * mutated through its own lifecycle (pending -> captured /
 * refunded / failed). It cannot carry a deposit + instalments
 * history, and its bank-transfer confirmation refuses anything
 * but the full order total. This module is the layer the managed
 * model actually runs on:
 *
 *   - OrderPaymentTerms: the deposit terms OF THIS ORDER's
 *     agreement (an agreed amount, set by an admin on the order;
 *     never a global percentage). Terms freeze once money has
 *     been recorded, so later changes can never rewrite an
 *     order's history.
 *   - OrderPaymentRecord: the append-only ledger. An admin
 *     records a CONFIRMED collection (method + reference +
 *     optional provider transaction id + optional proof
 *     reference). A record is never updated or deleted; a
 *     reversal or an internal refund is a new counter-row.
 *     Recording a method is bookkeeping — Fawry / InstaPay /
 *     Vodafone Cash / Paymob remain unconfigured provider stubs,
 *     and nothing here calls a provider or claims an integration.
 *
 * The order's received figure reconciles BOTH money paths: the
 * net ledger sum plus the provider Payment amount when that row
 * is captured (a checkout order paid in full through Stripe or a
 * confirmed bank transfer has genuinely been paid; the ledger is
 * the manual path alongside it, and the overpayment guard counts
 * both, so the two paths can never double-count headroom).
 *
 * Money is Prisma.Decimal end to end. Every write is one
 * transaction with its AuditLog row. Only ADMIN records money;
 * a customer can never set or alter a payment state, and no
 * vendor surface reads anything from this module.
 */

export const ORDER_PAYMENT_METHODS = [
  'bank_transfer',
  'fawry',
  'instapay',
  'vodafone_cash',
  'paymob',
  'stripe',
] as const;
export type OrderPaymentMethod = (typeof ORDER_PAYMENT_METHODS)[number];

export const ORDER_PAYMENT_STATUSES = [
  'UNPAID',
  'PAYMENT_FAILED',
  'PARTIALLY_PAID',
  'DEPOSIT_PAID',
  'PAID',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
] as const;
export type OrderPaymentStatus = (typeof ORDER_PAYMENT_STATUSES)[number];

/**
 * Status reconciliation (the user's proposed vocabulary vs the
 * codebase): UNPAID / PARTIALLY_PAID / DEPOSIT_PAID / PAID /
 * PAYMENT_FAILED / PARTIALLY_REFUNDED / REFUNDED are adopted as
 * the DERIVED order-level payment status. REFUND_PENDING is NOT
 * adopted: no refund-request workflow exists in the codebase —
 * a refund here is an admin-recorded completed counter-entry
 * (the money movement itself is a real-world transfer, exactly
 * like the bank-transfer provider's refund), so a "pending"
 * refund state would be a label without a process behind it.
 * The pre-existing PaymentStatus enum (pending / captured /
 * refunded / failed) stays the provider row's own lifecycle and
 * is untouched.
 */
export interface OrderPaymentFigures {
  orderId: string;
  currency: string;
  /** The order's total (the amount due). */
  total: string;
  /** Captured amount on the provider Payment row, if captured. */
  providerCaptured: string;
  /** Gross ledger collections. */
  ledgerCollected: string;
  /** Ledger reversals (counter-rows against collections). */
  ledgerReversed: string;
  /** Ledger refunds (internal records; no provider is called). */
  ledgerRefunded: string;
  /** providerCaptured + collected - reversed - refunded. */
  received: string;
  /** max(total - received, 0). */
  remaining: string;
  termsSet: boolean;
  /** The agreed deposit amount, or null when no terms are set. */
  depositRequired: string | null;
  depositBasis: string | null;
  depositSatisfied: boolean;
  fullyPaid: boolean;
  status: OrderPaymentStatus;
}

type Db = typeof prisma | Prisma.TransactionClient;

const ZERO = new Prisma.Decimal(0);

function dec(value: unknown): Prisma.Decimal {
  return value instanceof Prisma.Decimal ? value : new Prisma.Decimal(String(value ?? 0));
}

async function audit(
  db: Db,
  actorUserId: string,
  action: AuditAction,
  resource: string,
  details: Record<string, unknown>,
): Promise<void> {
  await db.auditLog.create({
    data: {
      userId: actorUserId,
      action,
      resource,
      details: details as any,
      ipAddress: 'unknown',
      userAgent: 'unknown',
      success: true,
    },
  });
}

function assertAdmin(actor: { userId: string; role: UserRole } | undefined): void {
  if (!actor || actor.role !== 'ADMIN') {
    throw new AuthorizationError('Only admins can record or manage order payments');
  }
  if (!actor.userId) throw new ValidationError('A recording admin is required');
}

/**
 * The single figures computation every reader (admin summary,
 * order projection, the PO deposit gate) shares, so the numbers
 * can never disagree between surfaces.
 */
export async function computeOrderPaymentFigures(
  orderId: string,
  db: Db = prisma,
): Promise<OrderPaymentFigures> {
  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order) throw new NotFoundError('Order');

  const payment = await db.payment.findUnique({ where: { orderId } });
  const providerCaptured =
    payment && payment.status === 'captured' ? dec(payment.amount) : ZERO;

  const records = await db.orderPaymentRecord.findMany({ where: { orderId } });
  let collected = ZERO;
  let reversed = ZERO;
  let refunded = ZERO;
  for (const record of records) {
    const amount = dec(record.amount);
    if (record.kind === 'collection') collected = collected.plus(amount);
    else if (record.kind === 'reversal') reversed = reversed.plus(amount);
    else if (record.kind === 'refund') refunded = refunded.plus(amount);
  }

  const terms = await db.orderPaymentTerms.findUnique({ where: { orderId } });
  const total = dec(order.total);
  const received = providerCaptured.plus(collected).minus(reversed).minus(refunded);
  const remaining = total.minus(received).comparedTo(ZERO) > 0 ? total.minus(received) : ZERO;
  const fullyPaid = total.comparedTo(ZERO) > 0 && received.comparedTo(total) >= 0;

  // Deposit gate semantics: fully paid always satisfies. With
  // terms set, the agreed amount decides (an explicit 0 deposit
  // is an affirmative recorded decision and satisfies). With NO
  // terms and not fully paid, the gate is CLOSED — the absence
  // of terms is never read as "no deposit required".
  const depositRequired = terms ? dec(terms.depositRequired) : null;
  const depositSatisfied = fullyPaid
    ? true
    : depositRequired !== null
      ? received.comparedTo(depositRequired) >= 0
      : false;

  let status: OrderPaymentStatus;
  if (refunded.comparedTo(ZERO) > 0 && received.comparedTo(ZERO) <= 0) status = 'REFUNDED';
  else if (refunded.comparedTo(ZERO) > 0) status = 'PARTIALLY_REFUNDED';
  else if (fullyPaid) status = 'PAID';
  else if (depositRequired !== null && depositSatisfied) status = 'DEPOSIT_PAID';
  else if (received.comparedTo(ZERO) > 0) status = 'PARTIALLY_PAID';
  else if (payment && payment.status === 'failed') status = 'PAYMENT_FAILED';
  else status = 'UNPAID';

  return {
    orderId,
    currency: order.currency || payment?.currency || 'EGP',
    total: total.toFixed(2),
    providerCaptured: providerCaptured.toFixed(2),
    ledgerCollected: collected.toFixed(2),
    ledgerReversed: reversed.toFixed(2),
    ledgerRefunded: refunded.toFixed(2),
    received: received.toFixed(2),
    remaining: remaining.toFixed(2),
    termsSet: !!terms,
    depositRequired: depositRequired ? depositRequired.toFixed(2) : null,
    depositBasis: terms?.depositBasis ?? null,
    depositSatisfied,
    fullyPaid,
    status,
  };
}

/** The bridge the purchase-order layer consumes (Stage 4B). */
export async function isDepositSatisfied(orderId: string, db: Db = prisma): Promise<boolean> {
  const figures = await computeOrderPaymentFigures(orderId, db);
  return figures.depositSatisfied;
}

export interface SetPaymentTermsInput {
  /** The agreed deposit AMOUNT (major units). */
  depositRequired: string | number;
  basis: 'percent_of_total' | 'fixed_amount';
  /** The fraction (0..1) when basis is percent_of_total. */
  depositPercent?: string | number | null;
}

/**
 * Set (or, before any money moves, correct) an order's deposit
 * terms. Refused once the received figure is non-zero: terms are
 * part of the agreement the money was collected against.
 */
/**
 * Mission Stage 4.1 (D5, as modified): is this order's terms
 * row the copy of terms a customer accepted on a quote? The
 * marker is the acceptance snapshot's `paymentTerms` key
 * (non-null only when the accepted quote carried terms) — no
 * new column. Legacy quote orders (snapshot without terms) and
 * checkout orders (no snapshot) are NOT agreement-frozen.
 */
export async function hasAgreementFrozenTerms(orderId: string, db: Db = prisma): Promise<boolean> {
  const snap = await db.orderQuoteSnapshot.findUnique({ where: { orderId } });
  const snapshot = (snap as { snapshot?: unknown } | null)?.snapshot as
    | Record<string, unknown>
    | null
    | undefined;
  return !!snapshot && snapshot.paymentTerms !== null && snapshot.paymentTerms !== undefined;
}

export async function setOrderPaymentTerms(
  actor: { userId: string; role: UserRole },
  orderId: string,
  input: SetPaymentTermsInput,
): Promise<OrderPaymentFigures> {
  assertAdmin(actor);
  // Mission Stage 4.1 (D5, as modified): terms transferred from
  // an accepted quote froze PERMANENTLY at acceptance. They
  // never re-open — not before money, not after money, and not
  // when every payment is later reversed and the net received
  // figure returns to exactly zero. (This overrides the Stage-4
  // money-freeze semantics below for quote-sourced orders only;
  // admin-set terms on other orders keep that behaviour.) No
  // amendment procedure exists in this stage. A rejected attempt
  // is AUDITABLE: an ORDER_PAYMENT_TERMS_EDIT_REJECTED audit row
  // (success=false) is written BEFORE the refusal is thrown, on
  // the non-transactional client, so the refusal cannot roll it
  // back.
  if (await hasAgreementFrozenTerms(orderId)) {
    await prisma.auditLog.create({
      data: {
        userId: actor.userId,
        action: AuditAction.ORDER_PAYMENT_TERMS_EDIT_REJECTED,
        resource: `order:${orderId}`,
        details: {
          reason: ERROR_REASONS.PAYMENT_TERMS_AGREEMENT_FROZEN,
          attempted: {
            depositRequired: String(input.depositRequired),
            basis: input.basis,
            depositPercent:
              input.depositPercent === undefined || input.depositPercent === null
                ? null
                : String(input.depositPercent),
          },
        } as any,
        ipAddress: 'unknown',
        userAgent: 'unknown',
        success: false,
      },
    });
    throw new ConflictError(
      'Payment terms are frozen: these terms were agreed with the customer when the quote was accepted and cannot be changed',
      ERROR_REASONS.PAYMENT_TERMS_AGREEMENT_FROZEN,
    );
  }
  if (input.basis !== 'percent_of_total' && input.basis !== 'fixed_amount') {
    throw new ValidationError(`Unknown deposit basis '${String(input.basis)}'`);
  }
  const depositRequired = dec(input.depositRequired);
  if (depositRequired.comparedTo(ZERO) < 0) {
    throw new ValidationError('The required deposit cannot be negative');
  }
  let depositPercent: Prisma.Decimal | null = null;
  if (input.basis === 'percent_of_total') {
    if (input.depositPercent === undefined || input.depositPercent === null) {
      throw new ValidationError('A percent basis requires the deposit percent');
    }
    depositPercent = dec(input.depositPercent);
    if (depositPercent.comparedTo(ZERO) < 0 || depositPercent.comparedTo(1) > 0) {
      throw new ValidationError('The deposit percent must be between 0 and 1');
    }
  }

  return prisma.$transaction(async (tx) => {
    if (await hasAgreementFrozenTerms(orderId, tx)) {
      throw new ConflictError(
        'Payment terms are frozen: these terms were agreed with the customer when the quote was accepted and cannot be changed',
        ERROR_REASONS.PAYMENT_TERMS_AGREEMENT_FROZEN,
      );
    }
    const figures = await computeOrderPaymentFigures(orderId, tx);
    if (dec(figures.received).comparedTo(ZERO) > 0) {
      throw new ConflictError(
        'Payment terms are frozen: payments have already been recorded against this order',
        ERROR_REASONS.PAYMENT_TERMS_FROZEN,
      );
    }
    if (depositRequired.comparedTo(dec(figures.total)) > 0) {
      throw new ValidationError('The required deposit cannot exceed the order total');
    }
    if (
      input.basis === 'percent_of_total' &&
      depositPercent !== null &&
      dec(figures.total).times(depositPercent).toFixed(2) !== depositRequired.toFixed(2)
    ) {
      throw new ValidationError(
        'The deposit amount does not equal the stated percent of the order total',
      );
    }
    await tx.orderPaymentTerms.upsert({
      where: { orderId },
      update: {
        depositRequired,
        depositBasis: input.basis,
        depositPercent,
        currency: figures.currency,
        setById: actor.userId,
      },
      create: {
        orderId,
        depositRequired,
        depositBasis: input.basis,
        depositPercent,
        currency: figures.currency,
        setById: actor.userId,
      },
    });
    await audit(tx, actor.userId, AuditAction.ORDER_PAYMENT_TERMS_SET, `order:${orderId}`, {
      depositRequired: depositRequired.toFixed(2),
      basis: input.basis,
      depositPercent: depositPercent ? depositPercent.toString() : null,
      currency: figures.currency,
    });
    return computeOrderPaymentFigures(orderId, tx);
  });
}

export interface RecordPaymentInput {
  amount: string | number;
  method: string;
  reference: string;
  providerTransactionId?: string | null;
  proofReference?: string | null;
  note?: string | null;
}

function assertMethod(method: string): void {
  if (!(ORDER_PAYMENT_METHODS as readonly string[]).includes(method)) {
    throw new ValidationError(
      `Unknown payment method '${method}'. Recorded methods: ${ORDER_PAYMENT_METHODS.join(', ')}`,
    );
  }
}

function assertReference(reference: string): string {
  const trimmed = (reference ?? '').trim();
  if (!trimmed) throw new ValidationError('A payment reference is required');
  return trimmed;
}

async function assertReferenceUnused(db: Db, reference: string): Promise<void> {
  const existing = await db.orderPaymentRecord.findUnique({ where: { reference } });
  if (existing) {
    throw new ConflictError(
      `Payment reference '${reference}' has already been recorded`,
      ERROR_REASONS.PAYMENT_REFERENCE_DUPLICATE,
    );
  }
}

async function assertProviderTxnUnused(db: Db, providerTransactionId?: string | null): Promise<void> {
  if (!providerTransactionId) return;
  const existing = await db.orderPaymentRecord.findUnique({
    where: { providerTransactionId },
  });
  if (existing) {
    throw new ConflictError(
      `Provider transaction '${providerTransactionId}' has already been recorded`,
      ERROR_REASONS.PAYMENT_PROVIDER_TXN_DUPLICATE,
    );
  }
}

/**
 * Record a CONFIRMED collection against an order. This is the
 * admin's attestation that money arrived (bank credit, wallet
 * transfer, cash desk) — never a customer's self-declaration and
 * never a provider call. The four moments stay distinct in the
 * data: the provider Payment row carries selection/initiation
 * (pending) and provider outcomes (failed); a ledger collection
 * exists only for money confirmed received.
 */
export async function recordOrderPayment(
  actor: { userId: string; role: UserRole },
  orderId: string,
  input: RecordPaymentInput,
): Promise<{ record: any; figures: OrderPaymentFigures }> {
  assertAdmin(actor);
  assertMethod(input.method);
  const reference = assertReference(input.reference);
  const amount = dec(input.amount);
  if (amount.comparedTo(ZERO) <= 0) {
    throw new ValidationError('A recorded payment amount must be positive');
  }

  return prisma.$transaction(async (tx) => {
    const figures = await computeOrderPaymentFigures(orderId, tx);
    await assertReferenceUnused(tx, reference);
    await assertProviderTxnUnused(tx, input.providerTransactionId);
    const newReceived = dec(figures.received).plus(amount);
    if (newReceived.comparedTo(dec(figures.total)) > 0) {
      // No silent overpayment and no general exception path in
      // this stage: an amount beyond the due total is refused
      // outright (a documented, approved exception workflow is
      // a decision item for the holder — see STAGE4-REPORT.md).
      throw new ConflictError(
        `Recording ${amount.toFixed(2)} would take the received total to ${newReceived.toFixed(2)}, beyond the order total ${figures.total}`,
        ERROR_REASONS.PAYMENT_OVERPAYMENT,
      );
    }
    const record = await tx.orderPaymentRecord.create({
      data: {
        orderId,
        kind: 'collection',
        amount,
        currency: figures.currency,
        method: input.method,
        reference,
        providerTransactionId: input.providerTransactionId ?? null,
        proofReference: input.proofReference ?? null,
        note: input.note ?? null,
        recordedById: actor.userId,
      },
    });
    await audit(tx, actor.userId, AuditAction.ORDER_PAYMENT_RECORDED, `order:${orderId}`, {
      recordId: record.id,
      amount: amount.toFixed(2),
      currency: figures.currency,
      method: input.method,
      reference,
      providerTransactionId: input.providerTransactionId ?? null,
    });
    return { record, figures: await computeOrderPaymentFigures(orderId, tx) };
  });
}

/**
 * Reverse a recorded collection with a counter-row (the original
 * row is never touched). The reversal's reference is derived
 * from the original record id, so it is unique by construction.
 */
export async function reverseOrderPayment(
  actor: { userId: string; role: UserRole },
  recordId: string,
  input: { reason: string },
): Promise<{ record: any; figures: OrderPaymentFigures }> {
  assertAdmin(actor);
  const reason = (input.reason ?? '').trim();
  if (!reason) throw new ValidationError('A reversal requires a reason');

  return prisma.$transaction(async (tx) => {
    const original = await tx.orderPaymentRecord.findUnique({ where: { id: recordId } });
    if (!original) throw new NotFoundError('Payment record');
    if (original.kind !== 'collection') {
      throw new ValidationError('Only a collection record can be reversed');
    }
    const existing = await tx.orderPaymentRecord.findFirst({
      where: { reversesRecordId: original.id, kind: 'reversal' },
    });
    if (existing) {
      throw new ConflictError('This payment record has already been reversed');
    }
    const record = await tx.orderPaymentRecord.create({
      data: {
        orderId: original.orderId,
        kind: 'reversal',
        amount: dec(original.amount),
        currency: original.currency,
        method: original.method,
        reference: `reversal:${original.id}`,
        note: reason,
        reversesRecordId: original.id,
        recordedById: actor.userId,
      },
    });
    await audit(tx, actor.userId, AuditAction.ORDER_PAYMENT_REVERSED, `order:${original.orderId}`, {
      recordId: record.id,
      reversesRecordId: original.id,
      amount: dec(original.amount).toFixed(2),
      currency: original.currency,
      reason,
    });
    return { record, figures: await computeOrderPaymentFigures(original.orderId, tx) };
  });
}

export interface RecordRefundInput {
  amount: string | number;
  method: string;
  reference: string;
  providerTransactionId?: string | null;
  note?: string | null;
}

/**
 * Record an internal refund: money returned to the customer
 * through a real-world channel, booked here by an admin. This
 * NEVER calls a payment provider — provider refund integrations
 * are out of this stage's scope (the bank-transfer provider's
 * own refund() remains the only provider-side refund path, for
 * its single-row flow).
 */
export async function recordOrderRefund(
  actor: { userId: string; role: UserRole },
  orderId: string,
  input: RecordRefundInput,
): Promise<{ record: any; figures: OrderPaymentFigures }> {
  assertAdmin(actor);
  assertMethod(input.method);
  const reference = assertReference(input.reference);
  const amount = dec(input.amount);
  if (amount.comparedTo(ZERO) <= 0) {
    throw new ValidationError('A recorded refund amount must be positive');
  }

  return prisma.$transaction(async (tx) => {
    const figures = await computeOrderPaymentFigures(orderId, tx);
    await assertReferenceUnused(tx, reference);
    await assertProviderTxnUnused(tx, input.providerTransactionId);
    if (amount.comparedTo(dec(figures.received)) > 0) {
      throw new ValidationError(
        `A refund of ${amount.toFixed(2)} exceeds the received amount ${figures.received}`,
      );
    }
    const record = await tx.orderPaymentRecord.create({
      data: {
        orderId,
        kind: 'refund',
        amount,
        currency: figures.currency,
        method: input.method,
        reference,
        providerTransactionId: input.providerTransactionId ?? null,
        note: input.note ?? null,
        recordedById: actor.userId,
      },
    });
    await audit(tx, actor.userId, AuditAction.ORDER_PAYMENT_REFUND_RECORDED, `order:${orderId}`, {
      recordId: record.id,
      amount: amount.toFixed(2),
      currency: figures.currency,
      method: input.method,
      reference,
    });
    return { record, figures: await computeOrderPaymentFigures(orderId, tx) };
  });
}

/** One ledger row as the admin surface sees it (explicit fields). */
export function projectPaymentRecord(record: any) {
  return {
    id: record.id,
    orderId: record.orderId,
    kind: record.kind,
    amount: dec(record.amount).toFixed(2),
    currency: record.currency,
    method: record.method,
    reference: record.reference,
    providerTransactionId: record.providerTransactionId ?? null,
    proofReference: record.proofReference ?? null,
    note: record.note ?? null,
    reversesRecordId: record.reversesRecordId ?? null,
    recordedById: record.recordedById,
    createdAt: record.createdAt,
  };
}

/** Admin summary: figures + terms + the full ledger, projected. */
export async function getOrderPaymentSummary(orderId: string) {
  const figures = await computeOrderPaymentFigures(orderId);
  const terms = await prisma.orderPaymentTerms.findUnique({ where: { orderId } });
  const records = await prisma.orderPaymentRecord.findMany({
    where: { orderId },
    orderBy: { createdAt: 'asc' },
  });
  return {
    figures,
    terms: terms
      ? {
          depositRequired: dec(terms.depositRequired).toFixed(2),
          depositBasis: terms.depositBasis,
          depositPercent: terms.depositPercent ? dec(terms.depositPercent).toString() : null,
          currency: terms.currency,
          setById: terms.setById,
          updatedAt: terms.updatedAt,
        }
      : null,
    records: records.map(projectPaymentRecord),
  };
}
