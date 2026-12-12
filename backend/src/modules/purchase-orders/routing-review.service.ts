import { prisma } from '../../lib/prisma';
import { ConflictError, InternalServerError, NotFoundError, ValidationError } from '../../utils/errors';
import { AuditAction } from '../../types';

/**
 * Mission Phase B (F2, DEC-8 + B3) — the SupplierRoutingReview
 * lifecycle.
 *
 * When PO creation's cost-engine evaluation refuses the routed
 * or directed supplier for a product-type group, DEC-8 forbids
 * silent fallback: the failure is persisted HERE, as an OPEN
 * review, and nothing routes anywhere else until an admin
 * decides. The review records the failure and the decision; it
 * never stores a cost and never grants eligibility — a directed
 * retry re-runs the engine on current data (and PO creation
 * re-verifies inside its own transaction).
 *
 * Invariants held by this module:
 * - At most one OPEN review per (orderId, productType): the
 *   migration's partial unique index is the data-layer backstop;
 *   repeated failures REFRESH the same OPEN row (its failure
 *   fields + spec), they never duplicate it. A concurrent-create
 *   loser catches P2002 and retries EXACTLY ONCE as a refresh.
 * - A refresh first re-checks that no live PO has since covered
 *   the group; if one has, there is nothing left to review.
 * - Status flips to RESOLVED in exactly one place: inside the
 *   PO-creation transaction, via closeReviewInTx, when a
 *   directed retry actually creates the PO.
 * - The admin decision is recorded on the OPEN row (status stays
 *   OPEN); ROUTING_REVIEW_RESOLVED is emitted for BOTH the
 *   decision and the closure, distinguished by details.stage
 *   ('alternative_selected' | 'po_created').
 * - Spec staleness: a recorded decision is invalidated BEFORE
 *   evaluation when the group's current spec no longer equals
 *   the review's stored spec snapshot (SPEC_CHANGED) — the
 *   discarded decision is preserved in the re-open event's
 *   details, never silently dropped. No STALE status exists.
 * - Every state change writes its audit row in the SAME
 *   transaction as the change. Audit rows are written only when
 *   an actor is supplied (AuditLog.userId is a real user FK);
 *   the HTTP paths always supply one.
 */

export interface RoutingGroupSpecItem {
  productId: string | null;
  materialCode: string | null;
  quantity: number;
}

export interface RoutingGroupSpec {
  items: RoutingGroupSpecItem[];
  currency: string;
}

/** Build the stored spec snapshot for one order item-group.
 *  Configuration only — product / material / quantity /
 *  currency. NO price keys, ever (the quote-request discipline). */
export function groupSpecOf(
  group: { items: { productId?: string | null; material?: string | null; quantity: number }[] },
  currency: string,
): RoutingGroupSpec {
  return {
    items: group.items.map((item) => ({
      productId: item.productId ?? null,
      materialCode: item.material ?? null,
      quantity: item.quantity,
    })),
    currency,
  };
}

const LIVE_PO_STATUSES = ['draft', 'pending', 'confirmed'];

/** Canonical form for storage and comparison: items sorted so
 *  the comparison never depends on row return order. */
export function canonicalSpec(spec: RoutingGroupSpec): RoutingGroupSpec {
  const items = [...spec.items]
    .map((item) => ({
      productId: item.productId ?? null,
      materialCode: item.materialCode ?? null,
      quantity: item.quantity,
    }))
    .sort((a, b) =>
      `${a.productId ?? ''}|${a.materialCode ?? ''}|${a.quantity}` <
      `${b.productId ?? ''}|${b.materialCode ?? ''}|${b.quantity}`
        ? -1
        : 1,
    );
  return { items, currency: spec.currency };
}

export function specsEqual(a: unknown, b: RoutingGroupSpec): boolean {
  if (a === null || typeof a !== 'object') return false;
  return JSON.stringify(canonicalSpec(a as RoutingGroupSpec)) === JSON.stringify(canonicalSpec(b));
}

async function auditReview(
  db: any,
  actorUserId: string | undefined,
  action: AuditAction,
  review: { id: string; orderId: string; productType: string },
  details: Record<string, unknown> = {},
): Promise<void> {
  if (!actorUserId) return;
  await db.auditLog.create({
    data: {
      userId: actorUserId,
      action,
      resource: `supplier-routing-review:${review.id}`,
      details: { orderId: review.orderId, productType: review.productType, ...details } as any,
      ipAddress: 'unknown',
      userAgent: 'unknown',
      success: true,
    },
  });
}

async function groupHasLivePO(db: any, orderId: string, productType: string): Promise<boolean> {
  const live = await db.purchaseOrder.findFirst({
    where: { orderId, productType, status: { in: LIVE_PO_STATUSES } },
    select: { id: true },
  });
  return live !== null;
}

export async function findOpenReview(
  orderId: string,
  productType: string,
  client: any = prisma,
): Promise<any | null> {
  return client.supplierRoutingReview.findFirst({
    where: { orderId, productType, status: 'OPEN' },
  });
}

export interface RoutingFailureContext {
  orderId: string;
  productType: string;
  routedVendorId: string;
  routedVendorName: string;
  failureReason: string;
  failureDetail: string;
  spec: RoutingGroupSpec;
}

export interface RoutingFailureInput extends RoutingFailureContext {
  actorUserId?: string;
}

/**
 * Create-or-refresh the OPEN review for a failed group, in its
 * own transaction, with its audit event. Returns the review, or
 * null when a live PO now covers the group (nothing to review).
 * A P2002 from the partial unique index (a concurrent creator
 * won) is retried EXACTLY ONCE as the refresh update; a second
 * failure surfaces as an error with the original diagnostics.
 */
export async function recordRoutingFailure(input: RoutingFailureInput): Promise<any | null> {
  const spec = canonicalSpec(input.spec);
  const write = async (tx: any, asRefresh: boolean): Promise<any | null> => {
    if (await groupHasLivePO(tx, input.orderId, input.productType)) {
      return null;
    }
    const existing = await findOpenReview(input.orderId, input.productType, tx);
    if (existing) {
      const updated = await tx.supplierRoutingReview.updateMany({
        where: { id: existing.id, status: 'OPEN' },
        data: {
          routedVendorId: input.routedVendorId,
          routedVendorName: input.routedVendorName,
          failureReason: input.failureReason,
          failureDetail: input.failureDetail,
          spec: spec as any,
        },
      });
      if (updated.count === 0) return null; // closed concurrently — nothing to refresh
      const row = await tx.supplierRoutingReview.findUnique({ where: { id: existing.id } });
      await auditReview(tx, input.actorUserId, AuditAction.ROUTING_REVIEW_OPENED, row, {
        refreshed: true,
        routedVendorId: input.routedVendorId,
        routedVendorName: input.routedVendorName,
        failureReason: input.failureReason,
        failureDetail: input.failureDetail,
      });
      return row;
    }
    if (asRefresh) {
      // The retry-as-update found no OPEN row to refresh: the
      // race resolved some other way (e.g. the winner's row was
      // already closed). Surface it rather than guessing.
      throw new InternalServerError(
        `routing review refresh found no OPEN review for order ${input.orderId} group ${input.productType} after a unique-index race`,
      );
    }
    const row = await tx.supplierRoutingReview.create({
      data: {
        orderId: input.orderId,
        productType: input.productType,
        status: 'OPEN',
        routedVendorId: input.routedVendorId,
        routedVendorName: input.routedVendorName,
        failureReason: input.failureReason,
        failureDetail: input.failureDetail,
        spec: spec as any,
      },
    });
    await auditReview(tx, input.actorUserId, AuditAction.ROUTING_REVIEW_OPENED, row, {
      refreshed: false,
      routedVendorId: input.routedVendorId,
      routedVendorName: input.routedVendorName,
      failureReason: input.failureReason,
      failureDetail: input.failureDetail,
    });
    return row;
  };

  try {
    return await prisma.$transaction(async (tx) => write(tx, false));
  } catch (error: any) {
    if (error?.code !== 'P2002') throw error;
    // Concurrent creation: exactly one retry, as the refresh.
    try {
      return await prisma.$transaction(async (tx) => write(tx, true));
    } catch (retryError: any) {
      throw new InternalServerError(
        `routing review write for order ${input.orderId} group ${input.productType} failed after one P2002 retry: ${retryError?.message ?? retryError}`,
      );
    }
  }
}

/**
 * The SPEC_CHANGED rule (plan §9.2): before a directed retry
 * evaluates a group whose OPEN review carries a recorded
 * decision, compare the group's CURRENT spec with the stored
 * snapshot. On difference, invalidate the decision BEFORE
 * evaluation: decision fields cleared, spec updated, and
 * ROUTING_REVIEW_OPENED re-emitted with cause 'SPEC_CHANGED'
 * and the discarded decision in its details. Returns true when
 * a decision was invalidated.
 */
export async function invalidateReviewDecisionIfSpecChanged(input: {
  orderId: string;
  productType: string;
  currentSpec: RoutingGroupSpec;
  actorUserId?: string;
}): Promise<boolean> {
  const review = await findOpenReview(input.orderId, input.productType);
  if (!review || review.resolvedVendorId === null) return false;
  if (specsEqual(review.spec, input.currentSpec)) return false;

  const discarded = {
    resolvedVendorId: review.resolvedVendorId,
    resolvedVendorName: review.resolvedVendorName,
    resolvedById: review.resolvedById,
    resolvedAt: review.resolvedAt ? new Date(review.resolvedAt).toISOString() : null,
    resolutionNote: review.resolutionNote,
    resolvedRfqId: review.resolvedRfqId,
  };
  await prisma.$transaction(async (tx) => {
    const updated = await tx.supplierRoutingReview.updateMany({
      where: { id: review.id, status: 'OPEN' },
      data: {
        resolvedVendorId: null,
        resolvedVendorName: null,
        resolvedById: null,
        resolvedAt: null,
        resolutionNote: null,
        resolvedRfqId: null,
        spec: canonicalSpec(input.currentSpec) as any,
      },
    });
    if (updated.count === 0) return;
    await auditReview(tx, input.actorUserId, AuditAction.ROUTING_REVIEW_OPENED, review, {
      refreshed: true,
      cause: 'SPEC_CHANGED',
      invalidatedDecision: discarded,
    });
  });
  return true;
}

/**
 * The ONLY place a review's status flips to RESOLVED: inside
 * the PO-creation transaction, when a directed retry actually
 * created the group's PO. Records the effecting vendor; when no
 * decision had been recorded, the closure itself supplies
 * resolvedById / resolvedAt and the audit details say so
 * (decisionRecorded: false). Returns the review id, or null
 * when no OPEN review exists for the group.
 */
export async function closeReviewInTx(
  tx: any,
  input: {
    orderId: string;
    productType: string;
    vendorId: string;
    vendorName: string;
    actorUserId?: string;
  },
): Promise<string | null> {
  const review = await findOpenReview(input.orderId, input.productType, tx);
  if (!review) return null;
  const decisionRecorded = review.resolvedVendorId !== null;
  const priorDecisionVendorId = decisionRecorded ? review.resolvedVendorId : null;
  const updated = await tx.supplierRoutingReview.updateMany({
    where: { id: review.id, status: 'OPEN' },
    data: {
      status: 'RESOLVED',
      resolvedVendorId: input.vendorId,
      resolvedVendorName: input.vendorName,
      ...(decisionRecorded
        ? {}
        : { resolvedById: input.actorUserId ?? null, resolvedAt: new Date() }),
    },
  });
  if (updated.count === 0) return null;
  await auditReview(tx, input.actorUserId, AuditAction.ROUTING_REVIEW_RESOLVED, review, {
    stage: 'po_created',
    decisionRecorded,
    ...(decisionRecorded && priorDecisionVendorId !== input.vendorId
      ? { priorDecisionVendorId }
      : {}),
    resolvedVendorId: input.vendorId,
    resolvedVendorName: input.vendorName,
  });
  return review.id;
}

// ---------------------------------------------------------------------------
// Admin reads + decision actions
// ---------------------------------------------------------------------------

export async function listRoutingReviews(filters: {
  status?: string;
  orderId?: string;
}): Promise<any[]> {
  return prisma.supplierRoutingReview.findMany({
    where: {
      ...(filters.status ? { status: filters.status as any } : {}),
      ...(filters.orderId ? { orderId: filters.orderId } : {}),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
}

export async function getRoutingReview(reviewId: string): Promise<any> {
  const review = await prisma.supplierRoutingReview.findUnique({ where: { id: reviewId } });
  if (!review) throw new NotFoundError('Supplier routing review');
  return review;
}

/**
 * Record the admin's alternative selection on the OPEN row. The
 * selection is NOT approval of capability or cost: it writes no
 * tier, changes no eligibility, and the directed retry still
 * runs the full engine.
 */
export async function resolveRoutingReview(
  actorUserId: string,
  reviewId: string,
  input: { alternativeVendorId?: unknown; note?: unknown },
): Promise<any> {
  if (typeof input.alternativeVendorId !== 'string' || input.alternativeVendorId.length === 0) {
    throw new ValidationError('alternativeVendorId is required');
  }
  const note =
    input.note === undefined || input.note === null || input.note === ''
      ? null
      : typeof input.note === 'string'
        ? input.note
        : (() => {
            throw new ValidationError('note must be a string');
          })();
  const review = await getRoutingReview(reviewId);
  if (review.status !== 'OPEN') {
    throw new ConflictError(`routing review is ${review.status.toLowerCase()}, not open`);
  }
  const vendor = await prisma.vendor.findUnique({ where: { id: input.alternativeVendorId } });
  if (!vendor) throw new NotFoundError('Vendor');

  return prisma.$transaction(async (tx) => {
    const updated = await tx.supplierRoutingReview.updateMany({
      where: { id: review.id, status: 'OPEN' },
      data: {
        resolvedVendorId: vendor.id,
        resolvedVendorName: vendor.companyName,
        resolvedById: actorUserId,
        resolvedAt: new Date(),
        resolutionNote: note,
      },
    });
    if (updated.count === 0) {
      throw new ConflictError('routing review is no longer open');
    }
    const row = await tx.supplierRoutingReview.findUnique({ where: { id: review.id } });
    if (!row) throw new ConflictError('routing review is no longer open');
    await auditReview(tx, actorUserId, AuditAction.ROUTING_REVIEW_RESOLVED, row, {
      stage: 'alternative_selected',
      resolvedVendorId: vendor.id,
      resolvedVendorName: vendor.companyName,
      resolutionNote: note,
    });
    return row;
  });
}

/** Dismiss an OPEN review. A note is required: a dismissal with
 *  no recorded reason would hide the failure DEC-8 exists to
 *  surface. */
export async function dismissRoutingReview(
  actorUserId: string,
  reviewId: string,
  input: { note?: unknown },
): Promise<any> {
  if (typeof input.note !== 'string' || input.note.trim().length === 0) {
    throw new ValidationError('a dismissal note is required');
  }
  const review = await getRoutingReview(reviewId);
  if (review.status !== 'OPEN') {
    throw new ConflictError(`routing review is ${review.status.toLowerCase()}, not open`);
  }
  return prisma.$transaction(async (tx) => {
    const updated = await tx.supplierRoutingReview.updateMany({
      where: { id: review.id, status: 'OPEN' },
      data: { status: 'DISMISSED', resolutionNote: input.note as string },
    });
    if (updated.count === 0) {
      throw new ConflictError('routing review is no longer open');
    }
    const row = await tx.supplierRoutingReview.findUnique({ where: { id: review.id } });
    if (!row) throw new ConflictError('routing review is no longer open');
    await auditReview(tx, actorUserId, AuditAction.ROUTING_REVIEW_DISMISSED, row, {
      resolutionNote: input.note,
    });
    return row;
  });
}
