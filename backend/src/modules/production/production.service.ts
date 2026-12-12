import { prisma } from "../../lib/prisma";
import {
  ConflictError,
  AuthorizationError,
  NotFoundError,
  ValidationError,
} from "../../utils/errors";
import { notificationHub } from "../notifications/notification-hub";
import { logger } from "../../utils/logger";
import { notificationService } from "../notifications/notifications.service";
import { approvalContentHash } from "../orders/approval-snapshot";
import { approvalService } from "../orders/approval.service";
import { ERROR_REASONS } from "../../utils/error-reasons";
import { recordProductionEvent } from "../production-events/production-event.service";
import { applyOrderFulfilmentDerivation } from "./order-fulfilment";

const context = {
  purchaseOrder: { include: { order: true } },
  vendor: true,
} as const;

/**
 * Mission Stage 5B (D6) — specification-snapshot integrity at
 * production start.
 *
 * The specification snapshot of record is the order's
 * ApprovalRequest (the same one PO creation binds to): its
 * contentHash covers the design's authored content
 * (designData/productId/variantId/sku/designConfig), its
 * designSnapshot freezes those fields, and its print/dieline
 * snapshot URLs point at frozen file copies whose sha256 are
 * recorded on the request. The PO carries the binding
 * (printFileUrl / dielineFileUrl copied from the approval) and
 * the Stage-4 costSpec (the frozen per-item record evaluated at
 * creation). There is no second snapshot system.
 *
 * Byte verification runs BEFORE the start transaction, exactly
 * as PO creation does it (approvalService.verifyBytes fetches
 * stored files; holding the order/PO row locks across storage
 * I/O would serialise starts on network latency). Everything
 * that can be re-checked from stored rows — approval status and
 * identity, the design content hash, the PO's file binding, the
 * order lines against the frozen records — is then re-verified
 * INSIDE the locked transaction below, so a design or approval
 * changed between the byte check and the lock is still refused.
 */
async function verifyApprovedSnapshotBytes(orderId: string): Promise<void> {
  const approval = await prisma.approvalRequest.findFirst({
    where: { orderId },
    orderBy: { createdAt: "desc" },
  });
  // A missing or unapproved snapshot is refused precisely by the
  // in-transaction check; bytes are only meaningful for the
  // approval that would bind.
  if (!approval || approval.status !== "approved") return;
  try {
    await approvalService.verifyBytes(approval);
  } catch (error) {
    if (error instanceof ConflictError) {
      throw new ConflictError(
        error.message,
        ERROR_REASONS.SPEC_SNAPSHOT_MISMATCH,
      );
    }
    throw error;
  }
}

/**
 * The in-transaction D6 gate. Reads stored truth only — nothing
 * from the caller's request is consulted. Returns the binding it
 * verified so the start event can name it.
 */
async function assertSpecSnapshotForStart(
  tx: any,
  po: any,
): Promise<{ approvalId: string; contentHash: string }> {
  const mismatch = (message: string) =>
    new ConflictError(message, ERROR_REASONS.SPEC_SNAPSHOT_MISMATCH);
  const approval = await tx.approvalRequest.findFirst({
    where: { orderId: po.orderId },
    orderBy: { createdAt: "desc" },
  });
  if (!approval || approval.status !== "approved") {
    // DEC-PO-05: documented DEC-PO-01 routing approval is the
    // conditional alternative for managed-sourcing orders with no
    // design approval pending and every live PO confirmed.
    const order = await tx.order.findUnique({ where: { id: po.orderId } });
    const pendingDesign = await tx.approvalRequest.findFirst({
      where: { orderId: po.orderId, status: "pending" },
    });
    const audits = await tx.auditLog.findMany({
      where: { resource: `order:${po.orderId}` },
      orderBy: { createdAt: "desc" },
    });
    const audit = audits.find(
      (row: { details: unknown }) =>
        ((row.details ?? {}) as Record<string, unknown>).decision === "DEC-PO-01",
    );
    const details = (audit?.details ?? {}) as Record<string, unknown>;
    const livePos = await tx.purchaseOrder.findMany({
      where: { orderId: po.orderId, status: { in: ["draft", "pending", "confirmed"] } },
      select: { status: true },
    });
    const routingApproved =
      !!order?.quoteId &&
      order.status === "vendor_confirmed" &&
      !pendingDesign &&
      details.decision === "DEC-PO-01" &&
      livePos.length > 0 &&
      livePos.every((row: { status: string }) => row.status === "confirmed");
    if (routingApproved) {
      return { approvalId: audit.id, contentHash: "dec-po-01-routing-approval" };
    }
    throw new ConflictError(
      "Production cannot start: no approved specification snapshot is bound to this purchase order; legacy purchase orders require explicit admin review",
      ERROR_REASONS.SPEC_SNAPSHOT_MISSING,
    );
  }
  const order = await tx.order.findUniqueOrThrow({
    where: { id: po.orderId },
    include: { items: true, design: true },
  });
  if (!order.design || order.design.id !== approval.designId) {
    throw mismatch(
      "Production cannot start: the order's design no longer matches the approved specification snapshot",
    );
  }
  if (approvalContentHash(order.design) !== approval.contentHash) {
    throw mismatch(
      "Production cannot start: the design changed after approval (content hash mismatch)",
    );
  }
  if (
    po.printFileUrl !== approval.printSnapshotUrl ||
    (po.dielineFileUrl ?? null) !== (approval.dielineSnapshotUrl ?? null)
  ) {
    throw mismatch(
      "Production cannot start: the purchase order's manufacturing files no longer match the approved snapshot",
    );
  }
  const snapshot = (approval.designSnapshot ?? {}) as Record<string, any>;
  for (const item of order.items) {
    if (item.designId && item.designId !== approval.designId) {
      throw mismatch(
        "Production cannot start: an order line references a design other than the approved one",
      );
    }
    if (item.designId === approval.designId) {
      if (
        item.productId &&
        snapshot.productId &&
        item.productId !== snapshot.productId
      ) {
        throw mismatch(
          "Production cannot start: an order line's product no longer matches the approved snapshot",
        );
      }
      if (item.sku && snapshot.sku && item.sku !== snapshot.sku) {
        throw mismatch(
          "Production cannot start: an order line's SKU no longer matches the approved snapshot",
        );
      }
      if (
        item.variantId &&
        snapshot.variantId &&
        item.variantId !== snapshot.variantId
      ) {
        throw mismatch(
          "Production cannot start: an order line's variant no longer matches the approved snapshot",
        );
      }
    }
  }
  // The Stage-4 costSpec is the PO's frozen per-item record
  // (product / material / quantity as evaluated at creation).
  // Order lines mutated after creation diverge from it.
  const specItems = (po.costSpec as any)?.items;
  if (Array.isArray(specItems) && specItems.length > 0) {
    const key = (productId: any, material: any, quantity: any) =>
      `${productId ?? ""}|${material ?? ""}|${quantity}`;
    const groupItems = order.items.filter(
      (item: any) => po.productType == null || item.productType === po.productType,
    );
    const frozen = specItems
      .map((entry: any) => key(entry.productId, entry.materialCode, entry.quantity))
      .sort();
    const current = groupItems
      .map((item: any) => key(item.productId, item.material, item.quantity))
      .sort();
    if (JSON.stringify(frozen) !== JSON.stringify(current)) {
      throw mismatch(
        "Production cannot start: order lines changed after the purchase order was created (divergence from the frozen per-item record)",
      );
    }
  }
  return { approvalId: approval.id, contentHash: approval.contentHash };
}

export class ProductionService {
  /** A retry observes the existing run; it never restarts or erases its progress. */
  async startProduction(poId: string, actor: { userId: string; role: string }) {
    // D6: verify the approved snapshot's file bytes before the
    // locked transaction (see verifyApprovedSnapshotBytes). A
    // missing PO keeps the transaction's own NotFound behaviour.
    const pre = await prisma.purchaseOrder.findUnique({
      where: { id: poId },
      select: { orderId: true },
    });
    if (pre) await verifyApprovedSnapshotBytes(pre.orderId);
    const result = await prisma.$transaction(async (tx) => {
      const lookup = await tx.purchaseOrder.findUnique({
        where: { id: poId },
        select: { orderId: true },
      });
      if (!lookup) throw new NotFoundError("Purchase Order");
      // Start requests lock order then PO. Other workflow writers are not
      // coordinated here; this is not a whole-lifecycle aggregate-state protocol.
      await tx.$queryRaw`SELECT id FROM orders WHERE id=${lookup.orderId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id=${poId} FOR UPDATE`;
      const po = await tx.purchaseOrder.findUniqueOrThrow({
        where: { id: poId },
        include: { order: true },
      });
      // Recheck the authenticated actor against the locked PO, not only the
      // controller's earlier observation. Direct DB/operator reassignment is possible.
      if (actor.role !== "ADMIN") {
        if (actor.role !== "VENDOR")
          throw new AuthorizationError(
            "Only the assigned vendor or admin may start production",
          );
        const vendor = await tx.vendor.findUnique({
          where: { userId: actor.userId },
          select: { id: true },
        });
        if (!vendor || vendor.id !== po.vendorId)
          throw new AuthorizationError(
            "You do not have access to this purchase order",
          );
      }
      const existing = await tx.production.findUnique({
        where: { poId },
        include: context,
      });
      if (existing && existing.vendorId !== po.vendorId)
        throw new ConflictError(
          "Production vendor differs from purchase order; manual investigation required",
        );
      if (existing && existing.status !== "not_started")
        return { production: existing, started: false };
      if (po.status !== "confirmed")
        throw new ValidationError(
          "PO must be confirmed before starting production",
        );
      if (!["vendor_confirmed", "in_production"].includes(po.order.status))
        throw new ConflictError("Order is not eligible to start production");
      // D6: a start transition (a fresh run, or a not_started row
      // being started) re-verifies the approved specification
      // snapshot against stored truth inside this locked
      // transaction. The idempotent return above (an already
      // started run) deliberately skips it: a retry observes the
      // run, it does not re-litigate its start.
      const binding = await assertSpecSnapshotForStart(tx, po);
      const production = existing
        ? await tx.production.update({
            where: { id: existing.id },
            data: {
              status: "in_progress",
              startedAt: new Date(),
              progressPercent: 0,
            },
            include: context,
          })
        : await tx.production.create({
            data: {
              poId,
              vendorId: po.vendorId,
              status: "in_progress",
              startedAt: new Date(),
              progressPercent: 0,
            },
            include: context,
          });
      // D7: the start event is written in this transaction, only
      // on the start transition itself — the idempotent return
      // above never reaches here, so a retry emits no second
      // PRODUCTION_STARTED.
      await recordProductionEvent(tx, {
        actor,
        action: "PRODUCTION_STARTED",
        orderId: po.orderId,
        poId,
        productionId: production.id,
        vendorId: po.vendorId,
        details: {
          approvalId: binding.approvalId,
          contentHash: binding.contentHash,
        },
      });
      // Stage 5C (D1): the order status is DERIVED from every
      // PO's own state — a start on this PO moves the order only
      // as far as the slowest open PO allows (previously this
      // wrote in_production unconditionally for a vendor_confirmed
      // order, which was the single-PO projection of this run).
      await applyOrderFulfilmentDerivation(tx, po.orderId);
      const orderCustomer = await tx.order.findUnique({
        where: { id: po.orderId },
        select: { orderNumber: true, customer: { select: { userId: true } } },
      });
      let published: { userId: string; notification: any } | undefined;
      if (orderCustomer?.customer?.userId) {
        const notice = await notificationService.createIfUnseenInTx(
          tx,
          orderCustomer.customer.userId,
          { entityType: "order", entityId: po.orderId },
          {
            type: "production_started",
            title: `Production started for ${orderCustomer.orderNumber}`,
            message: `Your order ${orderCustomer.orderNumber} is now in production.`,
            link: `/orders/${po.orderId}`,
          },
        );
        if (notice.status === "created" && notice.notification)
          published = {
            userId: orderCustomer.customer.userId,
            notification: notice.notification,
          };
      }
      return { production, started: true, published };
    });
    if ("published" in result && result.published) {
      try {
        notificationHub.publish(
          result.published.userId,
          result.published.notification,
        );
      } catch (error) {
        logger.warn(
          "Production-start notice persisted but realtime publish failed",
          error,
        );
      }
    }
    // Reload the relation after its atomic order transition rather than returning stale order state.
    return prisma.production.findUniqueOrThrow({
      where: { id: result.production.id },
      include: context,
    });
  }

  /**
   * Update production progress
   */
  async updateProgress(
    productionId: string,
    progressPercent: number,
    notes: string | undefined,
    actor: { userId: string; role: string },
  ): Promise<any> {
    if (
      !Number.isInteger(progressPercent) ||
      progressPercent < 0 ||
      progressPercent > 100
    ) {
      throw new ValidationError("Progress must be between 0 and 100");
    }

    return this.writeProgress(productionId, progressPercent, notes, actor);
  }

  /** Complete the current run without rewriting an already closed run. */
  async completeProduction(
    productionId: string,
    actor: { userId: string; role: string },
  ): Promise<any> {
    return this.writeProgress(productionId, 100, undefined, actor, true);
  }

  private async writeProgress(
    productionId: string,
    progressPercent: number,
    notes: string | undefined,
    actor: { userId: string; role: string },
    explicitCompletion = false,
  ) {
    return prisma.$transaction(async (tx) => {
      const lookup = await tx.production.findUnique({
        where: { id: productionId },
        select: { poId: true },
      });
      if (!lookup) throw new NotFoundError("Production");
      const poLookup = await tx.purchaseOrder.findUniqueOrThrow({
        where: { id: lookup.poId },
        select: { orderId: true },
      });
      await tx.$queryRaw`SELECT id FROM orders WHERE id=${poLookup.orderId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id=${lookup.poId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM productions WHERE id=${productionId} FOR UPDATE`;
      const production = await tx.production.findUniqueOrThrow({
        where: { id: productionId },
        include: { purchaseOrder: { include: { order: true } } },
      });
      if (actor.role !== "ADMIN") {
        if (actor.role !== "VENDOR")
          throw new AuthorizationError(
            "Only the assigned vendor or admin may change production",
          );
        const vendor = await tx.vendor.findUnique({
          where: { userId: actor.userId },
          select: { id: true },
        });
        if (
          !vendor ||
          vendor.id !== production.vendorId ||
          vendor.id !== production.purchaseOrder.vendorId
        )
          throw new AuthorizationError(
            "You do not have access to this production",
          );
      }
      if (production.vendorId !== production.purchaseOrder.vendorId)
        throw new ConflictError(
          "Production vendor differs from purchase order; manual investigation required",
        );
      if (["quality_review", "completed"].includes(production.status))
        throw new ConflictError(
          "Production run is closed for progress changes",
        );
      const completing =
        explicitCompletion ||
        (progressPercent === 100 && production.status === "in_progress");
      if (
        ["cancelled", "shipped", "delivered", "completed"].includes(
          production.purchaseOrder.order.status,
        )
      )
        throw new ConflictError("Order is closed for production changes");
      // E-1 (E-DEC-01 Option A): no progress on a cancelled or
      // rejected PO; evaluated on the locked re-read, before
      // any write.
      if (["cancelled", "rejected"].includes(production.purchaseOrder.status))
        throw new ConflictError(
          "Purchase order is closed for production",
          ERROR_REASONS.PO_CLOSED_FOR_PRODUCTION,
        );
      await tx.production.update({
        where: { id: productionId },
        data: {
          progressPercent,
          ...(notes === undefined ? {} : { notes }),
          ...(completing
            ? { status: "quality_review", completedAt: new Date() }
            : {}),
        },
      });
      // D7: progress / status events, in this transaction. The
      // completing transition is recorded as the status change it
      // is (in_progress -> quality_review); a plain progress
      // write is a progress event. A refused write above emits
      // neither.
      if (completing) {
        await recordProductionEvent(tx, {
          actor,
          action: "PRODUCTION_STATUS_CHANGED",
          orderId: production.purchaseOrder.orderId,
          poId: production.poId,
          productionId,
          vendorId: production.vendorId,
          details: {
            fromStatus: production.status,
            toStatus: "quality_review",
            via: explicitCompletion ? "complete_production" : "progress_100",
          },
        });
      } else {
        await recordProductionEvent(tx, {
          actor,
          action: "PRODUCTION_PROGRESS_UPDATED",
          orderId: production.purchaseOrder.orderId,
          poId: production.poId,
          productionId,
          vendorId: production.vendorId,
          details: {
            fromPercent: production.progressPercent,
            toPercent: progressPercent,
            notesUpdated: notes !== undefined,
          },
        });
      }
      // Stage 5C (D1): the order status is DERIVED from every
      // PO's own state. Previously this completing run dragged the
      // WHOLE order to quality_check even when another PO had not
      // started; now the order reaches quality_check only when
      // the priority table says the slowest open PO is there.
      if (completing)
        await applyOrderFulfilmentDerivation(
          tx,
          production.purchaseOrder.orderId,
        );
      return tx.production.findUniqueOrThrow({
        where: { id: productionId },
        include: { purchaseOrder: { include: { order: true } } },
      });
    });
  }

  /**
   * Get production by ID
   */
  async getProduction(productionId: string): Promise<any> {
    const production = await prisma.production.findUnique({
      where: { id: productionId },
      include: {
        purchaseOrder: {
          include: {
            order: {
              include: {
                items: true,
                design: {
                  include: {
                    files: true,
                  },
                },
              },
            },
          },
        },
        vendor: true,
        samples: true,
      },
    });

    if (!production) {
      throw new NotFoundError("Production");
    }

    return production;
  }
}

export const productionService = new ProductionService();
