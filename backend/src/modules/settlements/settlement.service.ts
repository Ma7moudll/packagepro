import { randomUUID } from 'crypto';
import { permissionService } from '../permissions/permission.service';
import { AuthorizationError } from '../../utils/errors';
import { prisma } from '../../lib/prisma';
import {
  NotFoundError,
  NotImplementedError,
  ValidationError,
  InternalServerError,
} from '../../utils/errors';
import { logger } from '../../utils/logger';
import { Prisma, OrderStatus } from '@prisma/client';
import axios from 'axios';

/** SEC-03a — bounded FX provider wait; failures are loud, never silently converted. */
export const FX_TIMEOUT_MS = 10_000;

/**
 * SEC-03a — runtime injection point for the timeout (tests shorten it
 * deterministically); defaults to the approved FX_TIMEOUT_MS.
 */
export const FX_RUNTIME = { timeoutMs: FX_TIMEOUT_MS };

/**
 * SEC-03a — a `processing` settlement older than this is considered stuck
 * (crashed processor). Shared by the admin recover route and the settlement
 * audit classifier. The age is a NECESSARY but not sufficient crash signal —
 * see the recover route's operational verification checklist.
 */
export const STALE_PROCESSING_THRESHOLD_MS = 24 * 60 * 60 * 1000;

/** 72h customer verification window before a settlement may be processed. */
export const VERIFICATION_PERIOD_MS = 72 * 60 * 60 * 1000;

/**
 * SEC-03a — order statuses a settlement-creating transition must never
 * overwrite.
 */
export const TERMINAL_ORDER_STATUSES: OrderStatus[] = [
  'delivered',
  'completed',
  'cancelled',
];

/**
 * SEC-03a — append an audit-trail entry to a settlement notes text. Every
 * runtime mutation of a settlement records why.
 */
export function appendNote(
  existing: string | null | undefined,
  entry: string
): string {
  const line = `[${new Date().toISOString()}] ${entry}`.slice(0, 500);
  return existing ? `${existing}\n${line}` : line;
}

/**
 * SEC-03a — fetch the USD→EGP rate. Only a successfully retrieved, finite,
 * positive rate is ever returned. NO hard-coded fallback: a provider failure,
 * timeout, or invalid payload must never produce a financial record — the
 * caller rolls the settlement back to pending and surfaces a clear error.
 */
export async function fetchUsdEgpRate(
  timeoutMs: number = FX_RUNTIME.timeoutMs
): Promise<number> {
  const res = await axios.get(`${process.env.EXCHANGE_RATE_API_URL}/latest/USD`, {
    params: {
      base: 'USD',
      symbols: 'EGP',
    },
    timeout: timeoutMs,
  });
  const rate = res?.data?.rates?.EGP;
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) {
    throw new InternalServerError(
      `FX provider returned invalid rate: ${String(rate)}`
    );
  }
  return rate;
}

/**
 * SEC-03a — ensure the (order, vendor) settlement reflects delivery.
 *
 * Callers: the DHL webhook delivery path, confirmPO, and acceptHandshake —
 * anywhere a vendor's POs become confirmed on a delivered order. MUST run
 * inside the caller's transaction; the gate's order-row updateMany is the
 * serialization point that closes the PO-confirmation race with the webhook.
 *
 * Gate: the order must be status='delivered' (idempotent updateMany — takes
 * the order row lock, no-ops otherwise, so cancelled/completed orders never
 * settle and undelivered orders defer settlement to their delivery event).
 *
 * Eligibility: only POs with status='confirmed'. Amount: Prisma.Decimal sum
 * of the vendor's confirmed PO costs, grouped per currency; mixed currencies
 * for one vendor are a stop-condition (skip + critical log — no settlement is
 * ever created from a mixed group).
 *
 * Guarded-write policy — runtime NEVER rewrites a non-pending settlement:
 *   absent                          → create pending (verification window from now)
 *   pending + amount/currency drift → conditional updateMany correction + notes
 *   processing/completed/failed     → never rewritten (critical log)
 */
export async function settleVendorForDeliveredOrder(
  tx: Prisma.TransactionClient,
  orderId: string,
  vendorId: string,
  reason: string,
  log: typeof logger = logger
): Promise<void> {
  // Gate + row lock: only a delivered order settles; every settlement creator
  // serializes on this updateMany.
  const gate = await tx.order.updateMany({
    where: { id: orderId, status: 'delivered' },
    data: { status: 'delivered' },
  });
  if (gate.count === 0) {
    return; // not delivered (or cancelled/completed) — nothing to settle
  }

  const pos = await tx.purchaseOrder.findMany({
    where: { orderId, vendorId },
  });
  const eligible = pos.filter((po) => po.status === 'confirmed');
  if (eligible.length === 0) {
    log.debug(
      `settle: vendor ${vendorId} has no confirmed POs on order ${orderId} — skipped (${reason})`
    );
    return;
  }

  const currencies = new Set(eligible.map((po) => po.currency));
  if (currencies.size > 1) {
    log.error(
      `CRITICAL: vendor ${vendorId} has mixed-currency confirmed POs on order ${orderId} — settlement skipped, manual finance review required (${reason})`
    );
    return;
  }
  const currency = eligible[0].currency;
  const amount = eligible.reduce<Prisma.Decimal>(
    (sum, po) => sum.plus(po.vendorCost),
    new Prisma.Decimal(0)
  );

  const existing = await tx.settlement.findUnique({
    where: { orderId_vendorId: { orderId, vendorId } },
  });

  if (!existing) {
    await tx.settlement.create({
      data: {
        orderId,
        vendorId,
        amount,
        currency,
        status: 'pending',
        verificationPeriodEndsAt: new Date(Date.now() + VERIFICATION_PERIOD_MS),
      },
    });
    log.info(
      `settlement created for vendor ${vendorId} on order ${orderId} (${reason})`
    );
    return;
  }

  if (existing.status === 'pending') {
    const unchanged =
      existing.currency === currency && existing.amount.equals(amount);
    if (unchanged) return;

    // Conditional correction — pending rows only. count 0 means a processing
    // claim landed between the read and the write; the amount that claim froze
    // wins and the correction is dropped (critical log).
    const corrected = await tx.settlement.updateMany({
      where: { orderId, vendorId, status: 'pending' },
      data: {
        amount,
        currency,
        notes: appendNote(
          existing.notes,
          `${reason}: corrected pending settlement to ${amount.toString()} ${currency}`
        ),
      },
    });
    if (corrected.count === 0) {
      const reread = await tx.settlement.findUnique({
        where: { orderId_vendorId: { orderId, vendorId } },
      });
      log.error(
        `CRITICAL: pending settlement correction lost for order ${orderId} vendor ${vendorId} — settlement is now '${reread?.status}'; runtime never rewrites a claimed settlement`
      );
    }
    return;
  }

  log.error(
    `CRITICAL: settlement ${existing.id} for order ${orderId} vendor ${vendorId} is '${existing.status}' — runtime never rewrites non-pending settlements (requested: ${amount.toString()} ${currency}, reason: ${reason})`
  );
}

export class SettlementService {
  /**
   * SEC-03a — the ONE processing implementation shared by the admin route and
   * the settlement worker: identical financial record and notification from
   * either entry point.
   *
   * CURRENT BEHAVIOUR: payout is NOT IMPLEMENTED. No bank/payout provider is
   * integrated, so this never simulates a transfer, never invents a receipt,
   * never marks a settlement completed and never notifies the vendor.
   *
   * Protocol:
   *  1. read-only probe (existence + verification window);
   *  2. ATOMIC claim pending→processing — one statement enforces 'pending'
   *     AND takes the row lock; exactly one caller wins, the rest reject;
   *  3. throw NotImplementedError (HTTP 501);
   *  catch → compensating rollback processing→pending + explicit note + rethrow.
   *
   * ROLLBACK INVARIANT — valid ONLY while the post-claim sequence contains
   * zero external side effects (today: none, nothing is sent anywhere). Once a
   * real bank transfer is initiated between claim and completion, automatic
   * rollback to pending is FORBIDDEN: recovery must first verify the
   * provider's transfer state (verify-then-resume), never an automatic retry.
   */
  async processSettlement(settlementId: string, actorId?: string): Promise<any> {
    // R20-B phase 1: payout authorization inside the service. No actor, no
    // explicit active grant, no processing — Admin role alone grants nothing,
    // and refusal happens before any settlement/snapshot/key/attempt change.
    if (!actorId || !(await permissionService.hasPermission(actorId, 'settlements.payout.execute'))) {
      throw new AuthorizationError('settlements.payout.execute is required');
    }
    // Phase 1 — read-only probe.
    const probe = await prisma.settlement.findUnique({
      where: { id: settlementId },
    });
    if (!probe) {
      throw new NotFoundError('Settlement');
    }
    if (new Date() < probe.verificationPeriodEndsAt) {
      throw new ValidationError('Verification period has not ended yet');
    }

    // R19.10 — frozen-snapshot mismatch refusal. Exact decimal comparison
    // (Prisma.Decimal, never Number); formatting differences with equal
    // value pass. The refusal note write is awaited and fail-closed: if it
    // throws, the claim never proceeds. The claim below also pins amount
    // and currency in its WHERE, so a concurrent edit between this check
    // and the claim cannot slip different values through.
    const frozen = probe.payoutSnapshot as
      | { amount?: string; currency?: string }
      | null;
    if (frozen?.amount !== undefined && frozen?.currency !== undefined) {
      const amountMatches = new Prisma.Decimal(frozen.amount).equals(probe.amount);
      const currencyMatches = frozen.currency === probe.currency;
      if (!amountMatches || !currencyMatches) {
        const field = !amountMatches ? 'amount' : 'currency';
        await prisma.settlement.update({
          where: { id: settlementId },
          data: {
            notes: appendNote(
              probe.notes,
              `claim refused: ${field} differs from frozen payout snapshot`
            ),
          },
        });
        throw new ValidationError(
          `Settlement ${field} differs from the frozen payout snapshot`
        );
      }
    }

    // Phase 2 — atomic claim (replaces the read-then-write status check).
    // R19 contract phase 1: the claim freezes the payout snapshot, sets the
    // stable business idempotency key and a fresh fencing token in the same
    // statement. No real payout is activated by this.
    const fencingToken = randomUUID();
    const claim = await prisma.settlement.updateMany({
      where: {
        id: settlementId,
        status: 'pending',
        ...(frozen?.amount !== undefined && frozen?.currency !== undefined
          ? { amount: new Prisma.Decimal(frozen.amount), currency: frozen.currency }
          : {}),
      },
      data: {
        status: 'processing',
        payoutIdempotencyKey: probe.payoutIdempotencyKey ?? `settlement:${probe.id}`,
        // Option C: one fixed payment operation. The snapshot freezes at the
        // first claim and is never overwritten by later attempts, even if
        // the settlement row's amount or currency changes afterwards.
        payoutSnapshot: probe.payoutSnapshot ?? {
          settlementId: probe.id,
          orderId: probe.orderId,
          vendorId: probe.vendorId,
          amount: probe.amount.toString(),
          currency: probe.currency,
          frozenAt: new Date().toISOString(),
        },
        payoutAttempt: { increment: 1 },
        payoutFencingToken: fencingToken,
      },
    });
    if (claim.count === 0) {
      throw new ValidationError('Settlement is not in pending status');
    }

    try {
      // No payout provider is integrated. Never simulate a transfer, never
      // invent a receipt and never mark the settlement completed or notify the
      // vendor: fail explicitly. The catch below reverts processing -> pending
      // with a note, so the row stays pending and nothing money-shaped is
      // written (no convertedAmount, exchangeRate, receiptUrl or processedAt).
      throw new NotImplementedError(
        'Settlement payout is not implemented: no transfer was made and the settlement remains pending'
      );
    } catch (error) {
      // Compensating rollback — targets ONLY processing rows, so a settlement
      // that already completed (e.g. email failed after completion) is never
      // reverted, and rows owned by nobody are untouched. Fresh notes read
      // keeps any concurrent audit-trail entry intact.
      const current = await prisma.settlement.findUnique({
        where: { id: settlementId },
        select: { notes: true },
      });
      await prisma.settlement.updateMany({
        // Fencing: only the claim holder may revert, and only because the
        // post-claim sequence still has zero external side effects. Once a
        // real transfer may have happened, reverting to pending is forbidden
        // and the row must go to unknown/reconciliation instead.
        where: { id: settlementId, status: 'processing', payoutFencingToken: fencingToken },
        data: {
          status: 'pending',
          payoutFencingToken: null,
          notes: appendNote(
            current?.notes ?? null,
            `claim reverted after failure: ${String(error).slice(0, 200)}`
          ),
        },
      });
      throw error;
    }
  }

  /**
   * SEC-03a — recover a settlement stuck in 'processing' (crashed processor).
   * The 24h age predicate is INSIDE the atomic updateMany, so a live claim
   * (whose updatedAt was just bumped by the claim itself) can never be
   * reverted. Age is a NECESSARY but not sufficient crash signal — the
   * invoking admin route documents the full operational verification
   * checklist that must precede any recovery call.
   */
  async recoverStaleSettlement(
    settlementId: string,
    adminUserId: string
  ): Promise<void> {
    const prior = await prisma.settlement.findUnique({
      where: { id: settlementId },
      select: { notes: true },
    });
    if (!prior) {
      throw new NotFoundError('Settlement');
    }

    const reverted = await prisma.settlement.updateMany({
      where: {
        id: settlementId,
        status: 'processing',
        updatedAt: { lt: new Date(Date.now() - STALE_PROCESSING_THRESHOLD_MS) },
      },
      data: {
        status: 'pending',
        notes: appendNote(
          prior.notes,
          `recovered from stale processing by admin ${adminUserId} at ${new Date().toISOString()}`
        ),
      },
    });
    if (reverted.count === 0) {
      throw new ValidationError(
        'Settlement is not recoverable (not processing, or not older than the staleness threshold)'
      );
    }
  }

  /**
   * Get settlement by ID
   */
  async getSettlement(settlementId: string): Promise<any> {
    const settlement = await prisma.settlement.findUnique({
      where: { id: settlementId },
      include: {
        order: {
          include: {
            purchaseOrders: {
              include: {
                vendor: true,
              },
            },
          },
        },
      },
    });

    if (!settlement) {
      throw new NotFoundError('Settlement');
    }

    return settlement;
  }

  /**
   * Get vendor payments
   */
  async getVendorPayments(
    vendorId: string,
    page: number = 1,
    limit: number = 20
  ): Promise<any> {
    const skip = (page - 1) * limit;

    const [settlements, total] = await Promise.all([
      prisma.settlement.findMany({
        where: { vendorId },
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          order: {
            select: {
              id: true,
              orderNumber: true,
              createdAt: true,
            },
          },
        },
      }),
      prisma.settlement.count({ where: { vendorId } }),
    ]);

    return {
      data: settlements,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
}

export const settlementService = new SettlementService();
