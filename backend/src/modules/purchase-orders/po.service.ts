import {approvalService} from '../orders/approval.service';
import {approvalContentHash} from '../orders/approval-snapshot';
import { Prisma } from '@prisma/client';
import { resolveProductIdBySlug } from '../catalog/resolve-product';
import { prisma } from '../../lib/prisma';
import {
  evaluateSupplierCosts,
  type SupplierCostClient,
} from '../supplier-cost/supplier-cost.service';
import {
  closeReviewInTx,
  groupSpecOf,
  invalidateReviewDecisionIfSpecChanged,
  recordRoutingFailure,
  type RoutingFailureContext,
} from './routing-review.service';
import { ERROR_REASONS } from '../../utils/error-reasons';
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../utils/errors';
import { UserRole } from '../../types';
import { logger } from '../../utils/logger';
import { settleVendorForDeliveredOrder } from '../settlements/settlement.service';
import { poGenerator } from './po-generator';
import { fileUploadService } from '../../services/file-upload/upload.service';
import { emailService } from '../../services/email/email.service';
import {
  attemptNotification,
  readNotificationStatus,
  type DeliveryColumns,
  type NotificationStatus,
} from '../notifications/notification-delivery';

const PO_NOTIFICATION_COLS: DeliveryColumns = {
  state: 'notificationState',
  failureCode: 'notificationFailureCode',
  attempts: 'notificationAttempts',
  lastAttemptAt: 'notificationLastAttemptAt',
  sentAt: 'notificationSentAt',
};
import { vendorRouterService } from '../../services/vendor-router/router.service';
import { handshakeService } from '../handshakes/handshake.service';
import { randomUUID } from 'crypto';
import { projectPOForVendor } from './po-vendor-view';
import {
  projectVendorProfileForPortal,
  projectHandshakeForVendor,
} from '../vendors/vendor-view';
import {
  computeOrderPaymentFigures,
  type OrderPaymentFigures,
} from '../payments/order-payment.service';
import { AuditAction } from '../../types';

/** Minimal shape of an order line needed for grouping and routing. */
export interface RoutedItem {
  productType: string;
  quantity: number;
  totalPrice: any; // Prisma Decimal
  material?: string | null;
  /** Catalogue product the line was configured from (the cost
   *  engine's spec key, with material). */
  productId?: string | null;
}

export interface ItemGroup {
  productType: string;
  items: RoutedItem[];
  /** Sum of quantities in the group (drives router MOQ scoring). */
  quantity: number;
  /** Sum of line totals (the group's SALE value — since Mission
   *  Stage 3 it no longer drives the vendor cost; the cost comes
   *  from the supplier-cost engine's approved tiers). */
  subtotal: number;
}

/**
 * Pure grouping: one item-group per productType, in first-seen order.
 * A mixed-vendor cart becomes several purchase orders — exactly one PO per
 * group (Step-4 Piece 4b).
 */
export function groupOrderItemsByProductType(items: RoutedItem[]): ItemGroup[] {
  const groups = new Map<string, ItemGroup>();

  for (const item of items) {
    let group = groups.get(item.productType);
    if (!group) {
      group = { productType: item.productType, items: [], quantity: 0, subtotal: 0 };
      groups.set(item.productType, group);
    }
    group.items.push(item);
    group.quantity += item.quantity;
    group.subtotal += Number(item.totalPrice ?? 0);
  }

  return Array.from(groups.values());
}

/**
 * Phase B: carries an in-transaction engine refusal out of the
 * PO-creation transaction, so the caller can persist the routing
 * review (in its own transaction, after the rollback) and
 * surface the same typed RFQ_REQUIRED error a pre-flight refusal
 * produces. Nothing from the rolled-back transaction survives.
 */
class InTxEligibilityFailure extends Error {
  constructor(
    public context: RoutingFailureContext,
    public item: RoutedItem,
  ) {
    super(`in-transaction eligibility failure: ${context.failureReason}`);
  }
}

/** The one typed refusal every engine failure on the PO path
 *  surfaces as — pre-flight and in-transaction alike. */
function rfqRequiredError(context: RoutingFailureContext, item: RoutedItem): ValidationError {
  return new ValidationError(
    `RFQ_REQUIRED: no approved supplier price for vendor ${context.routedVendorId} ` +
      `(${context.productType} group, product ${item.productId ?? 'none'}, ` +
      `material ${item.material ?? 'none'}): ` +
      `${context.failureReason} — ${context.failureDetail}`,
    undefined,
    ERROR_REASONS.RFQ_REQUIRED,
  );
}

export class POService {
  /**
   * Write a PO lifecycle audit row. AuditLog.userId is a real
   * user FK, so rows are written only when the caller supplied
   * an actor (the HTTP paths always do; trusted internal callers
   * that omit it keep the pre-Stage-4 no-audit behaviour, which
   * the report names explicitly).
   */
  private async auditPO(
    db: any,
    actorUserId: string | undefined,
    action: AuditAction,
    po: { id: string; orderId: string; vendorId: string },
    details: Record<string, unknown> = {},
  ): Promise<void> {
    if (!actorUserId) return;
    await db.auditLog.create({
      data: {
        userId: actorUserId,
        action,
        resource: `purchase-order:${po.id}`,
        details: { orderId: po.orderId, vendorId: po.vendorId, ...details } as any,
        ipAddress: 'unknown',
        userAgent: 'unknown',
        success: true,
      },
    });
  }

  /**
   * The send side-effect phase for ONE purchase order: PO PDF,
   * upload, handshake creation, vendor email — then, for a
   * 'draft' PO, the transition to 'pending' (sent) with sentAt.
   * Every step is idempotent (an existing document or handshake
   * is never recreated or re-emailed), so a failed send can be
   * retried safely. Legacy 'pending' POs resumed through this
   * phase keep their status (they were created as sent before
   * the draft lifecycle existed) and only gain sentAt if unset.
   */
  private async sendPOInternal(po: any, actorUserId?: string): Promise<any> {
    let current = po;
    if (!current.poDocumentUrl) {
      const poPDF = await poGenerator.generatePO(current.id);
      const poUpload = await fileUploadService.uploadFile(
        poPDF,
        `PO-${current.poNumber}.pdf`,
        'application/pdf',
        `purchase-orders/${current.id}`
      );
      current = await prisma.purchaseOrder.update({
        where: { id: current.id },
        data: { poDocumentUrl: poUpload.fileUrl },
        include: { vendor: { include: { user: true } }, order: true },
      });
    }

    let handshake = await prisma.handshake.findUnique({
      where: { poId: current.id },
    });
    let handshakeCreated = false;
    if (!handshake) {
      handshake = await handshakeService.createHandshake(current.id, current.vendorId);
      handshakeCreated = true;
    }

    // Phase D (DEC-5): the vendor email is a notification, never
    // part of the commercial commit. Its delivery state persists
    // on the PO row (approval pattern); failure is recorded and
    // reported as a typed status, never thrown into the committed
    // send. Attempt on first send (handshake just created) or when
    // a previous attempt is recorded failed; a legacy PO whose
    // handshake predates Phase D is not silently re-emailed — its
    // persisted state stays visible for administrative resend.
    let notification: NotificationStatus;
    if (handshakeCreated || current.notificationState === 'failed') {
      notification = await attemptNotification(
        prisma.purchaseOrder,
        current.id,
        PO_NOTIFICATION_COLS,
        () =>
          emailService.sendEmail({
            to: current.vendor.user.email,
            subject: `Purchase Order ${current.poNumber}`,
            template: 'po-notification',
            templateData: { po: current, handshake, vendor: current.vendor },
          }),
      );
    } else {
      notification = await readNotificationStatus(
        prisma.purchaseOrder,
        current.id,
        PO_NOTIFICATION_COLS,
      );
    }

    if (current.status === 'draft' || !current.sentAt) {
      current = await prisma.purchaseOrder.update({
        where: { id: current.id },
        data: {
          ...(current.status === 'draft' ? { status: 'pending' } : {}),
          sentAt: current.sentAt ?? new Date(),
        },
        include: { vendor: { include: { user: true } }, order: true },
      });
      await this.auditPO(prisma, actorUserId, AuditAction.PO_SENT_TO_VENDOR, current);
    }

    return { ...current, handshake, poDocumentUrl: current.poDocumentUrl, notification };
  }

  /**
   * Phase D (DEC-5): administrative resend of the vendor
   * notification. Admin-only, audited, claim-protected against
   * concurrent resends; never repeats the business transaction.
   */
  async resendPONotification(
    poId: string,
    actor: { userId: string; role: UserRole },
  ): Promise<any> {
    if (!actor || actor.role !== 'ADMIN') {
      throw new AuthorizationError('Only admins can resend purchase order notifications');
    }
    const po = await prisma.purchaseOrder.findUnique({
      where: { id: poId },
      include: { vendor: { include: { user: true } }, order: true, handshake: true },
    });
    if (!po) {
      throw new NotFoundError('Purchase Order');
    }
    if (!po.handshake) {
      throw new ConflictError('Purchase order has not been sent yet; there is no notification to resend');
    }
    const notification = await attemptNotification(
      prisma.purchaseOrder,
      po.id,
      PO_NOTIFICATION_COLS,
      () =>
        emailService.sendEmail({
          to: po.vendor.user.email,
          subject: `Purchase Order ${po.poNumber}`,
          template: 'po-notification',
          templateData: { po, handshake: po.handshake, vendor: po.vendor },
        }),
    );
    await this.auditPO(prisma, actor.userId, AuditAction.NOTIFICATION_RESENT, po, {
      notification: 'po_vendor_email',
      state: notification.state,
      ...(notification.failureCode ? { failureCode: notification.failureCode } : {}),
    });
    const fresh = await prisma.purchaseOrder.findUnique({
      where: { id: po.id },
      include: { vendor: { include: { user: true } }, order: true, handshake: true },
    });
    return { ...fresh, notification };
  }

  /**
   * Create Purchase Order(s) for an order.
   *
   * Multi-vendor (Step-4 Piece 4b): items are grouped by productType and each
   * group is routed independently, producing ONE PO per group. A single-type
   * order behaves exactly like the legacy single-PO flow (one PO, plain
   * poNumber without suffix). Groups are routed BEFORE any write, so an
   * unroutable group fails the whole operation without partial PO state.
   *
   * SEC-04A — authorization + idempotency:
   * - ADMIN-only: the controller enforces `requireAdmin`; when `actorRole`
   *   is supplied the service refuses anything but ADMIN as defense in
   *   depth (direct service callers that omit it are trusted internal code).
   * - Idempotent: if POs already exist for the order AND every one is
   *   complete (document uploaded + handshake created), a repeat call is
   *   refused with 409 instead of creating a second set. The old code
   *   re-created a full set on every call because it reset the order to
   *   `ready_for_routing` — the very status the create guard checks.
   * - The order stays `ready_for_routing` after creation on purpose: no
   *   OrderStatus value fits "POs created, awaiting vendor confirmation"
   *   (`vendor_confirmed` is set later, when the vendor accepts the
   *   handshake / confirms the PO). Re-runs are closed by the existing-POs
   *   guard above, not by a status move.
   * - PO rows are created atomically in one `$transaction` (claim the order
   *   row with a no-op update to serialize concurrent creators, re-check
   *   the status and the existing-PO count inside the transaction).
   *   The per-PO side effects (PDF, upload, handshake, email) run AFTER
   *   the transaction commits: `poGenerator.generatePO` re-reads the PO
   *   through the default Prisma client and cannot see uncommitted rows,
   *   so a single transaction around the whole loop is not feasible.
   *   If the side-effect phase fails part-way, the POs are left `pending`
   *   and a repeat call RESUMES them (completes the missing documents /
   *   handshakes) instead of creating duplicates or 409-ing.
   *
   * Mission Stage 4 — the draft lifecycle + deposit gate:
   * - New PO rows are created as 'draft' with the Stage-3 engine
   *   cost SNAPSHOTTED onto the row (costSpec / costTierId /
   *   costCapturedAt — copied values, never re-read from tiers).
   * - The send side-effect phase runs only when the order's
   *   required deposit is satisfied (Stage 4A figures). Otherwise
   *   the POs stay 'draft': prepared internally, NOT sent to the
   *   vendor, NOT a purchase commitment. An admin sends them
   *   later with sendPO once the gate passes. This replaces the
   *   pre-Stage-4 behaviour where creation and sending were one
   *   fused step — the blast radius is that callers of an UNPAID
   *   order now receive drafts (status 'draft', no handshake, no
   *   vendor email) instead of sent POs; paid orders flow exactly
   *   as before within the same call.
   * - Reassignment after a vendor rejection: 'rejected' and
   *   'cancelled' POs no longer occupy their group, so a repeat
   *   call creates a FRESH PO for the uncovered group — routing
   *   and engine costing run again, and the call itself is the
   *   admin's explicit reassignment action. A rejected PO is
   *   never edited or re-pointed at another vendor.
   *
   * Phase B (F2) — directed creation, routing reviews, final guard:
   * - `directedVendorId` (admin-only) replaces the router's
   *   proposal for every group in the call. It is an instruction,
   *   not a grant: the engine verifies the named supplier exactly
   *   like a routed one, and there is NO fallback (DEC-8).
   * - Any engine refusal — pre-flight or in-transaction —
   *   persists a SupplierRoutingReview (create-or-refresh, own
   *   transaction, audited) before the typed RFQ_REQUIRED error
   *   surfaces. No PO is written for a refused group.
   * - FINAL GUARD: inside the creation transaction, each group's
   *   vendor row is locked and the engine is re-run on the
   *   transaction client; the costs that commit are THOSE
   *   evaluations. A directed success closes the group's OPEN
   *   review in the same transaction.
   */
  async createPO(
    orderId: string,
    actorRole?: UserRole,
    actorUserId?: string,
    directedVendorId?: string,
  ): Promise<any> {
    if (actorRole !== undefined && actorRole !== 'ADMIN') {
      throw new AuthorizationError('Only admins can create purchase orders');
    }

    // Phase B (B4): directing creation to a named supplier is an
    // admin instruction, never a customer/vendor input. The
    // controller is admin-gated; the service refuses it for any
    // non-admin caller as defense in depth. A directed supplier
    // is a routing INSTRUCTION, not proof of eligibility: the
    // engine verifies it exactly like a routed one, and a failure
    // persists a routing review instead of falling back (DEC-8).
    const directed =
      directedVendorId !== undefined && directedVendorId !== null && directedVendorId !== '';
    if (directed && actorRole !== 'ADMIN') {
      throw new AuthorizationError('Only admins can direct a purchase order to a supplier');
    }

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: true,
        design: {
          include: {
            files: true,
          },
        },
      },
    });

    if (!order) {
      throw new NotFoundError('Order');
    }

    if (order.status !== 'ready_for_routing') {
      throw new ValidationError('Order is not ready for routing');
    }

    if (order.items.length === 0) {
      throw new ValidationError('Order has no items to route');
    }

    // Phase B (B4): the directed supplier must exist. Existence
    // only — NO eligibility pre-check here; the engine's verdict
    // is the only one, and it runs below.
    let directedVendor: any = null;
    if (directed) {
      directedVendor = await prisma.vendor.findUnique({
        where: { id: directedVendorId as string },
      });
      if (!directedVendor) throw new NotFoundError('Vendor');
    }

    const groups = groupOrderItemsByProductType(order.items);

    const existing = await prisma.purchaseOrder.findMany({
      where: { orderId },
      include: {
        vendor: { include: { user: true } },
        order: true,
        handshake: true,
      },
    });

    // Production files are shared across the POs of one order (there is a
    // single design at launch; per-group file split is a later piece).
    const approval=await prisma.approvalRequest.findFirst({where:{orderId},orderBy:{createdAt:'desc'}});
    const designApproved=!!approval&&approval.status==='approved'&&!!order.design&&order.design.id===approval.designId&&approvalContentHash(order.design)===approval.contentHash;
    // DEC-PO-02: conditional alternative for managed-sourcing orders
    // with a documented DEC-PO-01 routing approval and no design
    // approval pending. Any missing condition keeps the refusal.
    let routingApproved=false;
    if(!designApproved){
      const pendingDesign=await prisma.approvalRequest.findFirst({where:{orderId,status:'pending'}});
      const audit=await prisma.auditLog.findFirst({where:{resource:`order:${orderId}`},orderBy:{createdAt:'desc'}});
      const details=(audit?.details??{}) as Record<string,unknown>;
      routingApproved=!!order.quoteId&&order.status==='ready_for_routing'&&!pendingDesign&&details.decision==='DEC-PO-01'&&details.to==='ready_for_routing';
    }
    if(!designApproved&&!routingApproved)throw new ConflictError('No current snapshot-bound approval. Legacy orders require explicit admin review');
    if(designApproved&&order.items.some(i=>i.designId&&i.designId!==approval!.designId))throw new ConflictError('Multiple design inputs need separate approvals; routing refused');
    if(designApproved)await approvalService.verifyBytes(approval!);
    const printFile=designApproved?{fileUrl:approval!.printSnapshotUrl}:{fileUrl:null as string|null};
    const dielineFile=designApproved&&approval!.dielineSnapshotUrl?{fileUrl:approval!.dielineSnapshotUrl}:null;
    if(existing.some(po=>po.printFileUrl!==printFile.fileUrl||po.dielineFileUrl!==(dielineFile?.fileUrl??null)))throw new ConflictError('Existing PO attachments do not match approved snapshot; manual reconciliation required');

    // Mission Stage 4: classify the existing POs. LIVE statuses
    // occupy their product group; 'rejected'/'cancelled' rows are
    // history and leave the group uncovered (reassignment). A
    // live PO is SENT-COMPLETE when it is pending/confirmed with
    // its document and handshake in place.
    const LIVE = ['draft', 'pending', 'confirmed'];
    const liveExisting = existing.filter((po: any) => LIVE.includes(po.status));
    const isSentComplete = (po: any) =>
      (po.status === 'pending' || po.status === 'confirmed') && !!po.poDocumentUrl && !!po.handshake;
    // Legacy rows without a productType keep the pre-Stage-4
    // all-or-nothing semantics exactly.
    const hasLegacyUntyped = liveExisting.some((po: any) => po.productType == null);

    let groupsToCreate: ItemGroup[] = groups;
    let sendCandidates: any[] = [];
    if (liveExisting.length > 0) {
      if (hasLegacyUntyped) {
        if (liveExisting.every(isSentComplete)) {
          throw new ConflictError('Purchase orders already exist for this order');
        }
        groupsToCreate = [];
        sendCandidates = liveExisting.filter((po: any) => !isSentComplete(po));
      } else {
        const coveredTypes = new Set(liveExisting.map((po: any) => po.productType));
        groupsToCreate = groups.filter((group) => !coveredTypes.has(group.productType));
        if (groupsToCreate.length === 0 && liveExisting.every(isSentComplete)) {
          throw new ConflictError('Purchase orders already exist for this order');
        }
        sendCandidates = liveExisting.filter((po: any) => !isSentComplete(po));
      }
    }

    // Mission Stage 4: the deposit gate is computed ONCE, from
    // the Stage-4A ledger figures. It never blocks preparation
    // (draft creation); it gates only the send phase below.
    const figures: OrderPaymentFigures = await computeOrderPaymentFigures(orderId);

    let created: any[] = [];
    if (groupsToCreate.length > 0) {
      // Phase B (B4/B5): the vendor per group — the router's
      // proposal, or, on a directed call, the admin's named
      // supplier for EVERY group. The router is not consulted
      // for directed groups, and there is no fallback within the
      // call (DEC-8): a directed failure persists a review.
      const groupVendors: any[] = directed
        ? groupsToCreate.map(() => directedVendor)
        : (
            await Promise.all(
              groupsToCreate.map((group) =>
                vendorRouterService.routeOrder({
                  orderId,
                  requirements: { material: group.items[0]?.material ?? undefined },
                  quantity: group.quantity,
                }),
              ),
            )
          ).map((routing) => routing.selectedVendor);

      // Phase B (§9.2): on a directed call, a recorded review
      // decision whose stored spec no longer matches the group's
      // current spec is invalidated BEFORE any evaluation.
      if (directed) {
        for (const group of groupsToCreate) {
          await invalidateReviewDecisionIfSpecChanged({
            orderId,
            productType: group.productType,
            currentSpec: groupSpecOf(group, order.currency ?? 'EGP'),
            actorUserId,
          });
        }
      }

      // Pre-flight: cost every group through the supplier-cost
      // engine — the chosen vendor's APPROVED, in-window price
      // tiers — never as a percentage of the group's sale
      // subtotal (the retired 60% rule). A group the chosen
      // vendor cannot price refuses the whole creation HERE,
      // before any PO write, with the typed RFQ_REQUIRED
      // reason — and the failure is first persisted as a
      // routing review (DEC-8/B3): the honest state is "an
      // admin must decide", not an invented cost or a silent
      // reroute. The costs that COMMIT are recomputed inside
      // the creation transaction below (the Phase B final
      // guard); this pass is the fail-fast gate and the
      // review's failure source, never the grant.
      for (let i = 0; i < groupsToCreate.length; i++) {
        const group = groupsToCreate[i];
        const vendor = groupVendors[i];
        for (const item of group.items) {
          // Legacy orders: resolve product identity at PO time
          // only, without modifying historical order data.
          const resolvedProductId = item.productId ?? (await resolveProductIdBySlug(item.productType));
          const result = await evaluateSupplierCosts({
            vendorId: vendor.id,
            productId: resolvedProductId,
            materialCode: item.material ?? null,
            quantity: item.quantity,
            currency: order.currency ?? 'EGP',
          });
          const evaluation = result.evaluations[0];
          if (!evaluation || evaluation.status !== 'COST_FOUND' || evaluation.totalCost === null) {
            const context: RoutingFailureContext = {
              orderId,
              productType: group.productType,
              routedVendorId: vendor.id,
              routedVendorName: evaluation?.companyName ?? vendor.companyName,
              failureReason: evaluation?.reason ?? 'NO_ELIGIBLE_VENDOR',
              failureDetail: evaluation?.selectionReason ?? 'no evaluation',
              spec: groupSpecOf(group, order.currency ?? 'EGP'),
            };
            await recordRoutingFailure({ ...context, actorUserId });
            throw rfqRequiredError(context, item);
          }
        }
      }

      // Atomic PO-row creation. The no-op order update takes the order row
      // lock, serializing concurrent creators; the second creator then sees
      // the first creator's committed POs in the count check and 409s.
      try {
        created = await prisma.$transaction(
        async (tx) => {
          const claimed = await tx.order.updateMany({
            where: { id: orderId, status: 'ready_for_routing' },
            data: { status: 'ready_for_routing' },
          });
          if (claimed.count === 0) {
            throw new ConflictError(
              'Order is not ready for routing (status changed concurrently)'
            );
          }
          if(designApproved&&approval){
            await tx.$queryRaw`SELECT id FROM designs WHERE id = ${approval.designId} FOR UPDATE`;
            const bound=await tx.design.findUniqueOrThrow({where:{id:approval.designId}});
            const current=await tx.approvalRequest.findUniqueOrThrow({where:{id:approval.id}});
            if(current.status!=='approved'||approvalContentHash(bound)!==approval.contentHash)throw new ConflictError('Approved design changed before routing');
          }
          // Mission Stage 4: the duplicate guard is per product
          // group over LIVE POs (the pre-Stage-4 any-PO count
          // would block reassignment after a rejection). The
          // migration's partial unique index is the data-layer
          // backstop for the same rule.
          const liveAlready = await tx.purchaseOrder.findMany({
            where: { orderId, status: { in: LIVE } },
            select: { productType: true },
          });
          const liveTypes = new Set(liveAlready.map((po: any) => po.productType));
          if (groupsToCreate.some((group) => liveTypes.has(group.productType))) {
            throw new ConflictError(
              'Purchase orders already exist for this order'
            );
          }

          const rows: any[] = [];
          const year = new Date().getFullYear();
          for (let i = 0; i < groupsToCreate.length; i++) {
            const group = groupsToCreate[i];
            const vendor = groupVendors[i];

            // Phase B FINAL GUARD: the eligibility + approved-
            // cost verdict that commits this PO is computed
            // HERE, inside the creation transaction, on the
            // transaction's own reads — never trusted from the
            // router, the admin review, or the pre-flight above.
            // The vendor row is locked first, so a concurrent
            // vendor status change (suspend / deactivate /
            // unverify) either commits before this evaluation
            // (and is seen) or waits for this transaction. A
            // refusal aborts the whole transaction; the caller
            // persists the routing review after the rollback.
            await tx.$queryRaw`SELECT id FROM vendors WHERE id = ${vendor.id} FOR UPDATE`;
            let groupCost = new Prisma.Decimal(0);
            const specItems: any[] = [];
            for (const item of group.items) {
              const result = await evaluateSupplierCosts(
                {
                  vendorId: vendor.id,
                  productId: item.productId ?? (await resolveProductIdBySlug(item.productType)),
                  materialCode: item.material ?? null,
                  quantity: item.quantity,
                  currency: order.currency ?? 'EGP',
                },
                tx as unknown as SupplierCostClient,
              );
              const evaluation = result.evaluations[0];
              if (!evaluation || evaluation.status !== 'COST_FOUND' || evaluation.totalCost === null) {
                throw new InTxEligibilityFailure(
                  {
                    orderId,
                    productType: group.productType,
                    routedVendorId: vendor.id,
                    routedVendorName: evaluation?.companyName ?? vendor.companyName,
                    failureReason: evaluation?.reason ?? 'NO_ELIGIBLE_VENDOR',
                    failureDetail: evaluation?.selectionReason ?? 'no evaluation',
                    spec: groupSpecOf(group, order.currency ?? 'EGP'),
                  },
                  item,
                );
              }
              groupCost = groupCost.plus(evaluation.totalCost);
              specItems.push({
                productId: evaluation.matchedSpec.productId,
                materialCode: evaluation.matchedSpec.materialCode,
                quantity: evaluation.quantity,
                priceTierId: evaluation.priceTierId,
                unitCost: evaluation.unitCost,
                totalCost: evaluation.totalCost,
                currency: evaluation.currency,
                validFrom: evaluation.validFrom,
                validUntil: evaluation.validUntil,
                leadTimeDays: evaluation.leadTimeDays,
              });
            }
            const tierIds = [...new Set(specItems.map((entry) => entry.priceTierId).filter(Boolean))];

            // Phase B (B3): a directed retry that creates the
            // PO closes the group's OPEN review in THIS
            // transaction — the only place a review's status
            // flips to RESOLVED.
            let routingReviewId: string | null = null;
            if (directed) {
              routingReviewId = await closeReviewInTx(tx, {
                orderId,
                productType: group.productType,
                vendorId: vendor.id,
                vendorName: vendor.companyName,
                actorUserId,
              });
            }

            // Mission Stage 3/4: the engine cost from the
            // in-transaction evaluation above (approved tiers of
            // the chosen vendor, Decimal-exact), snapshotted
            // onto the row; later tier changes never reach it.
            const vendorCost = groupCost;

            // The suffix keeps poNumbers unique and readable when an order splits.
            const suffix = groups.length > 1 ? `-${group.productType.toUpperCase()}-${i + 1}` : '';
            const poNumber = `PO-${year}-${randomUUID().substring(0, 8).toUpperCase()}${suffix}`;

            const row = await tx.purchaseOrder.create({
              data: {
                orderId,
                vendorId: vendor.id,
                poNumber,
                productType: group.productType,
                vendorCost,
                costTierId: tierIds.length === 1 ? tierIds[0] : null,
                costSpec: {
                  engine: 'supplier-cost',
                  reason: 'APPROVED_TIER_MATCH',
                  items: specItems,
                  // Phase B (B4): the direction that produced
                  // this PO, and the review it closed, ride the
                  // internal snapshot (admin-only surface).
                  ...(directed ? { directedVendorId: directedVendorId as string } : {}),
                  ...(routingReviewId ? { routingReviewId } : {}),
                },
                costCapturedAt: new Date(),
                printFileUrl: printFile?.fileUrl,
                dielineFileUrl: dielineFile?.fileUrl,
                status: 'draft',
              },
              include: {
                vendor: { include: { user: true } },
                order: true,
              },
            });
            await this.auditPO(tx, actorUserId, AuditAction.PO_CREATED, row, {
              poNumber: row.poNumber,
              productType: group.productType,
              vendorCost: vendorCost.toFixed(2),
              currency: order.currency ?? 'EGP',
              ...(directed ? { directedVendorId: directedVendorId as string } : {}),
            });
            rows.push(row);
          }
          return rows;
        },
        { maxWait: 10000, timeout: 30000 },
        );
      } catch (error) {
        if (error instanceof InTxEligibilityFailure) {
          // The transaction rolled back — no PO, no assignment
          // persists. Persist the failure as a routing review in
          // its own transaction, then surface the same typed
          // refusal the pre-flight produces.
          await recordRoutingFailure({ ...error.context, actorUserId });
          throw rfqRequiredError(error.context, error.item);
        }
        throw error;
      }
    }

    // Send phase (post-commit). Runs ONLY when the deposit gate
    // passes; otherwise every candidate stays exactly as it is
    // (drafts stay draft, legacy rows stay unsent) and the caller
    // sees the gate state in the response.
    // DEC-PO-03: creation ends at draft. Sending is an explicit,
    // separate operation; no send, notification or audit side
    // effect of sending runs here.
    const candidates = [...created, ...sendCandidates];
    const completed: any[] = [];
    for (const po of candidates) {
      const handshake = await prisma.handshake.findUnique({ where: { poId: po.id } });
      const notification = await readNotificationStatus(prisma.purchaseOrder, po.id, PO_NOTIFICATION_COLS);
      completed.push({ ...po, handshake, poDocumentUrl: po.poDocumentUrl, notification });
    }
    // POs that were already sent-complete are part of the order's
    // live set and are returned alongside, so the response always
    // describes the full live commitment set.
    const alreadyComplete = await Promise.all(
      liveExisting.filter(isSentComplete).map(async (po: any) => ({
        ...po,
        notification: await readNotificationStatus(prisma.purchaseOrder, po.id, PO_NOTIFICATION_COLS),
      })),
    );
    const all = [...alreadyComplete, ...completed];

    // NOTE (SEC-04A): the order deliberately stays `ready_for_routing`
    // (the legacy code wrote the same value back here — a no-op). See the
    // class doc above for why no status move is made.
    return {
      purchaseOrders: all,
      // Legacy singular shape for consumers that only read the first PO.
      purchaseOrder: all[0] ?? null,
      count: all.length,
      // Mission Stage 4: the deposit gate state behind this call.
      depositGate: {
        satisfied: figures.depositSatisfied,
        status: figures.status,
        depositRequired: figures.depositRequired,
        received: figures.received,
        remaining: figures.remaining,
      },
    };
  }

  /**
   * Mission Stage 4: send ONE draft PO to its vendor (the gated
   * transition). ADMIN-only, deposit-gated: a draft whose order
   * has not satisfied its required deposit is refused with the
   * typed DEPOSIT_NOT_SATISFIED reason and stays a draft. There
   * is NO general override in this stage (see STAGE4-REPORT.md).
   */
  async sendPO(
    poId: string,
    actor: { userId: string; role: UserRole },
  ): Promise<any> {
    if (!actor || actor.role !== 'ADMIN') {
      throw new AuthorizationError('Only admins can send purchase orders');
    }
    const po = await prisma.purchaseOrder.findUnique({
      where: { id: poId },
      include: { vendor: { include: { user: true } }, order: true },
    });
    if (!po) {
      throw new NotFoundError('Purchase Order');
    }
    if (po.status !== 'draft') {
      throw new ConflictError(
        `Purchase order cannot be sent from status '${po.status}'`,
        ERROR_REASONS.PO_NOT_SENDABLE,
      );
    }
    const figures = await computeOrderPaymentFigures(po.orderId);
    if (!figures.depositSatisfied) {
      throw new ConflictError(
        `The required deposit for order ${po.orderId} is not satisfied ` +
          `(received ${figures.received} of ${figures.total}` +
          `${figures.depositRequired ? `, deposit required ${figures.depositRequired}` : ', no deposit terms set'}); ` +
          'the purchase order stays a draft',
        ERROR_REASONS.DEPOSIT_NOT_SATISFIED,
      );
    }
    return this.sendPOInternal(po, actor.userId);
  }

  /**
   * Mission Stage 4: cancel a PO as a documented admin action
   * (reason required, audited). Allowed from draft / pending /
   * confirmed — cancelling is the documented way to retire a
   * confirmed PO; a rejected or already-cancelled PO is refused.
   * The row is never deleted and never edited in place beyond
   * this transition.
   *
   * Phase C / F3 (DEC-4, approved 2026-12-11): ordinary
   * cancellation is allowed only BEFORE production starts.
   * Once a production run exists (pending or started), while QA
   * or rework is open, or after shipment/delivery, ordinary
   * cancellation is refused with PO_CANCELLATION_BLOCKED and
   * nothing changes. The exceptional post-production admin
   * workflow DEC-4 envisages is a separate future build; it is
   * deliberately not created here.
   *
   * Concurrency: the guard runs inside the transaction under
   * the house lock order (order row, then PO row, FOR UPDATE) —
   * the same locks startProduction, QA, rework and sample
   * writers take — so cancellation serialises against
   * production start, QA creation and rework creation instead
   * of racing them. Whichever side takes the locks first wins:
   * a winning cancellation leaves the PO cancelled, which the
   * production-start guard then refuses; a winning start/QA/
   * rework leaves dependent activity the guard below refuses
   * to cancel under.
   */
  async cancelPO(
    poId: string,
    actor: { userId: string; role: UserRole },
    reason: string,
  ): Promise<any> {
    if (!actor || actor.role !== 'ADMIN') {
      throw new AuthorizationError('Only admins can cancel purchase orders');
    }
    const trimmed = (reason ?? '').trim();
    if (!trimmed) throw new ValidationError('A cancellation requires a reason');
    return prisma.$transaction(async (tx) => {
      const lookup = await tx.purchaseOrder.findUnique({
        where: { id: poId },
        select: { orderId: true },
      });
      if (!lookup) {
        throw new NotFoundError('Purchase Order');
      }
      await tx.$queryRaw`SELECT id FROM orders WHERE id=${lookup.orderId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id=${poId} FOR UPDATE`;
      const po = await tx.purchaseOrder.findUniqueOrThrow({
        where: { id: poId },
        include: { order: true, production: true },
      });
      if (!['draft', 'pending', 'confirmed'].includes(po.status)) {
        throw new ConflictError(
          `Purchase order cannot be cancelled from status '${po.status}'`
        );
      }
      const blocked = (detail: string) =>
        new ConflictError(
          `Purchase order cannot be cancelled: ${detail}. ` +
            'Ordinary cancellation is only available before production starts (DEC-4)',
          ERROR_REASONS.PO_CANCELLATION_BLOCKED,
        );
      if (po.production) {
        throw blocked(
          po.production.status === 'not_started'
            ? 'a production run is already recorded for it (pending start)'
            : `production has already started (run status '${po.production.status}')`,
        );
      }
      const openInspection = await tx.qualityInspection.findFirst({
        where: {
          poId,
          OR: [{ status: 'DRAFT' }, { status: 'SUBMITTED', decision: null }],
        },
        select: { id: true },
      });
      if (openInspection) {
        throw blocked('a quality inspection is open for it');
      }
      const openRework = await tx.reworkRecord.findFirst({
        where: { poId, status: { in: ['REQUESTED', 'IN_PROGRESS', 'COMPLETED'] } },
        select: { id: true, status: true },
      });
      if (openRework) {
        throw blocked(`a rework cycle is still open for it (status '${openRework.status}')`);
      }
      const shipment = await tx.shipment.findUnique({
        where: { orderId: po.orderId },
        select: { status: true },
      });
      if (
        ['shipped', 'delivered', 'completed'].includes(po.order.status) ||
        (shipment &&
          ['picked_up', 'in_transit', 'out_for_delivery', 'delivered'].includes(
            shipment.status,
          ))
      ) {
        throw blocked('the order has already shipped');
      }
      const updated = await tx.purchaseOrder.update({
        where: { id: poId },
        data: {
          status: 'cancelled',
          cancelledAt: new Date(),
          cancellationReason: trimmed,
        },
      });
      await this.auditPO(tx, actor.userId, AuditAction.PO_CANCELLED, po, { reason: trimmed });
      return updated;
    });
  }

  /**
   * Get PO by ID
   */
  async getPO(poId: string, actor: { userId: string; role: UserRole }): Promise<any> {
    const po = await prisma.purchaseOrder.findUnique({
      where: { id: poId },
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
        vendor: true,
        handshake: true,
        production: true,
      },
    });

    if (!po) {
      throw new NotFoundError('Purchase Order');
    }

    if (actor.role !== 'ADMIN') {
      const vendor = actor.role === 'VENDOR' ? await prisma.vendor.findUnique({ where: { userId: actor.userId } }) : null;
      if (!vendor || vendor.id !== po.vendorId) throw new NotFoundError('Purchase Order');
      // The PO projection spreads the PO's own scalars, which would
      // otherwise carry the fully-included vendor row (internal
      // profile fields) and handshake row (reminder bookkeeping)
      // through untouched — project both embedded rows as well.
      const projected: Record<string, any> = projectPOForVendor(po);
      if (po.vendor) {
        projected.vendor = projectVendorProfileForPortal(po.vendor);
      }
      if (po.handshake) {
        projected.handshake = projectHandshakeForVendor(po.handshake);
      }
      return projected;
    }
    return po;
  }

  /**
   * Confirm PO receipt by vendor.
   *
   * SEC-03a: transactional with the shared settlement helper — if the order
   * is already delivered, the vendor's settlement is ensured in the same
   * transaction (the helper's order-row gate is the serialization point that
   * closes the PO-confirmation race with the DHL webhook delivery path).
   *
   * SEC-04A — ownership + state gate:
   * - Only the vendor who owns the PO (`po.vendorId` matches the caller's
   *   Vendor profile) or ADMIN may confirm. Any other caller gets 403.
   *   `actor` is optional: direct service callers that omit it (trusted
   *   internal code, e.g. the DHL webhook tests) skip the ownership check.
   * - Only a `pending` PO can be confirmed; an already-`confirmed` (or
   *   otherwise moved) PO is refused with 409. This also closes the
   *   confirm-then-settle amplification: confirming a PO on a delivered
   *   order creates a real settlement, so the confirm path must be
   *   ownership-checked first.
   */
  async confirmPO(
    poId: string,
    actor?: { userId: string; role: UserRole }
  ): Promise<any> {
    return prisma.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.findUnique({
        where: { id: poId },
      });

      if (!po) {
        throw new NotFoundError('Purchase Order');
      }

      if (actor) {
        if (actor.role === 'ADMIN') {
          // Admin may confirm any PO.
        } else if (actor.role === 'VENDOR') {
          const vendor = await tx.vendor.findUnique({
            where: { userId: actor.userId },
          });
          if (!vendor || vendor.id !== po.vendorId) {
            throw new AuthorizationError(
              'You do not own this purchase order'
            );
          }
        } else {
          throw new AuthorizationError(
            'Only the owning vendor or an admin can confirm a purchase order'
          );
        }
      }

      if (po.status !== 'pending') {
        throw new ConflictError(
          `Purchase order cannot be confirmed from status '${po.status}'`
        );
      }

      const updated = await tx.purchaseOrder.update({
        where: { id: poId },
        data: {
          status: 'confirmed',
          confirmedAt: new Date(),
        },
      });

      // Mission Stage 4: every PO transition is audited (when the
      // caller supplied an actor — see auditPO).
      await this.auditPO(tx, actor?.userId, AuditAction.PO_CONFIRMED, po);

      await settleVendorForDeliveredOrder(
        tx,
        po.orderId,
        po.vendorId,
        'po-confirmed',
        logger
      );

      // DEC-PO-04: when every live PO of the order is confirmed,
      // the order moves ready_for_routing -> vendor_confirmed in
      // this same transaction, with its own audit record. A
      // cancelled PO never counts as a confirmation and never
      // blocks completion. Production never starts here.
      const livePos = await tx.purchaseOrder.findMany({
        where: { orderId: po.orderId, status: { in: ['draft', 'pending', 'confirmed'] } },
        select: { status: true },
      });
      if (livePos.length > 0 && livePos.every((row) => row.status === 'confirmed')) {
        const moved = await tx.order.updateMany({
          where: { id: po.orderId, status: 'ready_for_routing' },
          data: { status: 'vendor_confirmed' },
        });
        if (moved.count === 1 && actor?.userId) {
          await tx.auditLog.create({
            data: {
              userId: actor.userId,
              action: 'REGISTER',
              resource: `order:${po.orderId}`,
              details: { decision: 'DEC-PO-04', from: 'ready_for_routing', to: 'vendor_confirmed' },
              ipAddress: 'api',
              userAgent: 'api',
            },
          });
        }
      }

      return updated;
    });
  }
}

export const poService = new POService();
