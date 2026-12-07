import { prisma } from "../../lib/prisma";
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../../utils/errors";
import { ERROR_REASONS } from "../../utils/error-reasons";
import { recordProductionEvent } from "../production-events/production-event.service";

/**
 * Mission Stage 5D — the rework workflow.
 *
 * Stage 5C's ReworkRecord was a metrics shell: a REWORK_REQUIRED
 * decision opened it, a follow-up inspection closed its
 * re-inspection link, and that was all. This service turns the
 * SAME record into the workflow entity — there is no parallel
 * rework table and no second source of truth:
 *
 *   REQUESTED ──start──▶ IN_PROGRESS ──complete──▶ COMPLETED
 *   COMPLETED ──re-inspection decision──▶ CLOSED_ACCEPTED
 *                                       │ REOPENED (decision
 *                                       │   required rework again;
 *                                       │   a NEW record, chained
 *                                       │   via previousReworkId,
 *                                       │   carries the new cycle)
 *                                       └ CLOSED_REJECTED
 *
 * The three closing states land ONLY in qa.service's
 * applyReworkClosure, driven by the re-inspection's quality
 * decision — this service exposes no close operation at all, so
 * a rework cannot be closed without a re-inspection + decision.
 * "Re-inspection pending" is derived (COMPLETED with no
 * re-inspection linked), never stored.
 *
 * Responsibility (the managed-reseller model): PackagePro keeps
 * the commercial relationship and every quality decision. The
 * ASSIGNED vendor executes — start and complete — through the
 * vendor-scoped paths here; a vendor can never approve results,
 * edit the originating decision, or touch another vendor's
 * rework. An admin may record execution on a vendor's behalf
 * (the event names the admin as actor and the vendor as the
 * party on whose behalf they acted — the D7 mediated pattern).
 * Reassignment is admin-only, reasoned, and appends to the
 * record's assignmentHistory; the new assignee gains access to
 * THIS rework's execution context only.
 *
 * Money: nothing in this module reads or writes a price, a cost,
 * a margin, a payment, or a settlement. proposedResponsibleParty
 * is analytic metadata for a later stage; it moves nothing.
 *
 * The actor always comes from the authenticated request (the
 * controller resolves it); no method here reads an actor or a
 * role from a request body.
 */

export interface ReworkActor {
  userId: string;
  role: string;
}

/** Statuses from which no further transition is possible. */
export const REWORK_TERMINAL_STATUSES = [
  "CLOSED_ACCEPTED",
  "REOPENED",
  "CLOSED_REJECTED",
] as const;

/** Statuses that block QA completion of the run (an open cycle).
 * REOPENED is deliberately absent: it is terminal for its record
 * because a NEWER record carries the live cycle. */
export const REWORK_OPEN_STATUSES = [
  "REQUESTED",
  "IN_PROGRESS",
  "COMPLETED",
] as const;

function quantityInvalid(message: string): ValidationError {
  return new ValidationError(
    message,
    undefined,
    ERROR_REASONS.REWORK_QUANTITY_INVALID,
  );
}

function assertNonNegativeInteger(
  value: number | null | undefined,
  field: string,
): void {
  if (value === null || value === undefined) return;
  if (!Number.isInteger(value) || value < 0) {
    throw quantityInvalid(
      `Rework ${field} must be a non-negative integer when recorded`,
    );
  }
}

/**
 * Validate the quantities a REWORK_REQUIRED decision records.
 * producedQuantity is the run's produced total for the PO group
 * (frozen by the caller from the order lines). Rules: nothing
 * negative, nothing above what was produced. The six quantities
 * are distinct facts — no value is ever defaulted from another.
 */
export function validateDecisionQuantities(input: {
  producedQuantity: number | null;
  defectiveQuantity?: number | null;
  requiredQuantity?: number | null;
  affectedQuantity?: number | null;
}): void {
  assertNonNegativeInteger(input.defectiveQuantity, "defective quantity");
  assertNonNegativeInteger(input.requiredQuantity, "required quantity");
  assertNonNegativeInteger(input.affectedQuantity, "affected quantity");
  if (input.producedQuantity !== null) {
    for (const [field, value] of [
      ["defective", input.defectiveQuantity],
      ["required", input.requiredQuantity],
      ["affected", input.affectedQuantity],
    ] as const) {
      if (value != null && value > input.producedQuantity) {
        throw quantityInvalid(
          `Rework ${field} quantity (${value}) exceeds the quantity produced for this purchase order (${input.producedQuantity})`,
        );
      }
    }
  }
}

/**
 * Validate the outcome quantities a re-inspection decision
 * records against the rework it closes: accepted + rejected
 * partition (a subset of) what was actually reworked — a unit
 * cannot be counted twice, and an outcome cannot exceed the
 * reworked total or the produced total.
 */
export function validateOutcomeQuantities(
  rework: {
    producedQuantity: number | null;
    reworkedQuantity: number | null;
  },
  input: {
    acceptedQuantity?: number | null;
    rejectedQuantity?: number | null;
  },
): void {
  assertNonNegativeInteger(input.acceptedQuantity, "accepted quantity");
  assertNonNegativeInteger(input.rejectedQuantity, "rejected quantity");
  const accepted = input.acceptedQuantity ?? null;
  const rejected = input.rejectedQuantity ?? null;
  if (accepted !== null && rejected !== null) {
    const total = accepted + rejected;
    if (
      rework.reworkedQuantity !== null &&
      total > rework.reworkedQuantity
    ) {
      throw quantityInvalid(
        `Accepted + rejected quantities (${total}) exceed the quantity actually reworked (${rework.reworkedQuantity})`,
      );
    }
    if (
      rework.producedQuantity !== null &&
      total > rework.producedQuantity
    ) {
      throw quantityInvalid(
        `Accepted + rejected quantities (${total}) exceed the quantity produced for this purchase order (${rework.producedQuantity})`,
      );
    }
  }
}

/** Lock order → PO → production → rework (the house lock order)
 * and load the record with its run, PO and order. */
async function lockRework(tx: any, reworkId: string) {
  const probe = await tx.reworkRecord.findUnique({
    where: { id: reworkId },
    select: { productionId: true },
  });
  if (!probe) throw new NotFoundError("Rework Record");
  const poLookup = await tx.production.findUniqueOrThrow({
    where: { id: probe.productionId },
    select: { poId: true },
  });
  const orderLookup = await tx.purchaseOrder.findUniqueOrThrow({
    where: { id: poLookup.poId },
    select: { orderId: true },
  });
  await tx.$queryRaw`SELECT id FROM orders WHERE id=${orderLookup.orderId} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id=${poLookup.poId} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM productions WHERE id=${probe.productionId} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM rework_records WHERE id=${reworkId} FOR UPDATE`;
  const production = await tx.production.findUniqueOrThrow({
    where: { id: probe.productionId },
    include: { purchaseOrder: { include: { order: true } } },
  });
  const rework = await tx.reworkRecord.findUniqueOrThrow({
    where: { id: reworkId },
  });
  if (rework.productionId !== production.id) {
    throw new ConflictError(
      "Rework record does not belong to the locked production run",
    );
  }
  return { rework, production };
}

function eventLinkage(rework: any, production: any) {
  return {
    orderId: production.purchaseOrder.orderId,
    poId: production.poId,
    productionId: production.id,
    vendorId: production.vendorId,
    reworkId: rework.id,
    decisionId: rework.decisionId,
    inspectionId: null as string | null,
  };
}

/**
 * Resolve the executing party for a vendor/admin action on a
 * rework record. Returns whether the action is admin-mediated
 * (an admin recording execution for the assigned vendor).
 * A vendor acts ONLY on a record currently assigned to them —
 * assignment, not the PO's vendor, is the execution right.
 */
async function assertExecutor(
  tx: any,
  rework: any,
  actor: ReworkActor,
): Promise<{ mediated: boolean }> {
  if (actor.role === "ADMIN") {
    return { mediated: rework.assignedVendorId != null };
  }
  if (actor.role !== "VENDOR") {
    throw new AuthorizationError(
      "Only the assigned vendor or an admin may act on a rework record",
    );
  }
  const vendor = await tx.vendor.findUnique({
    where: { userId: actor.userId },
    select: { id: true },
  });
  if (!vendor || vendor.id !== rework.assignedVendorId) {
    throw new AuthorizationError(
      "This rework is not assigned to your vendor account",
    );
  }
  return { mediated: false };
}

function invalidTransition(rework: any, action: string): ConflictError {
  return new ConflictError(
    `Rework in status '${rework.status}' cannot ${action}`,
    ERROR_REASONS.REWORK_INVALID_TRANSITION,
  );
}

export class ReworkService {
  /**
   * Start execution of a REQUESTED rework. The assigned vendor
   * starts their own; an admin may start it on the vendor's
   * behalf (recorded as mediated). No other transition out of
   * REQUESTED exists.
   */
  async startRework(reworkId: string, actor: ReworkActor): Promise<any> {
    return prisma.$transaction(async (tx) => {
      const { rework, production } = await lockRework(tx, reworkId);
      const { mediated } = await assertExecutor(tx, rework, actor);
      if (rework.status !== "REQUESTED") {
        throw invalidTransition(rework, "be started");
      }
      const updated = await tx.reworkRecord.update({
        where: { id: reworkId },
        data: {
          status: "IN_PROGRESS",
          startedAt: new Date(),
          startedById: actor.userId,
        },
      });
      await recordProductionEvent(tx, {
        actor,
        action: "REWORK_STARTED",
        ...eventLinkage(rework, production),
        details: {
          assignedVendorId: rework.assignedVendorId,
          mediated,
        },
      });
      return updated;
    });
  }

  /**
   * Complete execution of an IN_PROGRESS rework. Records the
   * quantity ACTUALLY reworked (a distinct fact from the
   * required quantity), the completer, and an optional evidence
   * reference. Reworking more than required is refused unless a
   * justification is recorded with the completion. Completion
   * accepts NOTHING: the run still needs a re-inspection and a
   * new quality decision (qa.service) before it can complete.
   */
  async completeRework(
    reworkId: string,
    input: {
      reworkedQuantity: number;
      evidenceRef?: string | null;
      overRequiredJustification?: string | null;
    },
    actor: ReworkActor,
  ): Promise<any> {
    return prisma.$transaction(async (tx) => {
      const { rework, production } = await lockRework(tx, reworkId);
      const { mediated } = await assertExecutor(tx, rework, actor);
      if (rework.status !== "IN_PROGRESS") {
        throw invalidTransition(rework, "be completed");
      }
      assertNonNegativeInteger(input.reworkedQuantity, "reworked quantity");
      if (
        rework.producedQuantity !== null &&
        input.reworkedQuantity > rework.producedQuantity
      ) {
        throw quantityInvalid(
          `Reworked quantity (${input.reworkedQuantity}) exceeds the quantity produced for this purchase order (${rework.producedQuantity})`,
        );
      }
      let justification = (input.overRequiredJustification ?? "").trim();
      if (
        rework.requiredQuantity !== null &&
        input.reworkedQuantity > rework.requiredQuantity
      ) {
        if (!justification) {
          throw quantityInvalid(
            `Reworked quantity (${input.reworkedQuantity}) exceeds the required quantity (${rework.requiredQuantity}); record a justification with the completion or correct the quantity`,
          );
        }
      } else {
        justification = "";
      }
      const updated = await tx.reworkRecord.update({
        where: { id: reworkId },
        data: {
          status: "COMPLETED",
          reworkedQuantity: input.reworkedQuantity,
          overRequiredJustification: justification || null,
          completedAt: new Date(),
          completedById: actor.userId,
          completionEvidenceRef: input.evidenceRef ?? null,
        },
      });
      await recordProductionEvent(tx, {
        actor,
        action: "REWORK_COMPLETED",
        ...eventLinkage(rework, production),
        details: {
          assignedVendorId: rework.assignedVendorId,
          reworkedQuantity: input.reworkedQuantity,
          mediated,
        },
      });
      return updated;
    });
  }

  /**
   * Reassign execution to a different vendor (ADMIN only, with a
   * recorded reason). The history is append-only: the entry is
   * added to assignmentHistory, never rewritten. The new vendor
   * gains execution access to THIS record only; nothing about
   * the previous vendor's other data moves. A completed or
   * closed record cannot be reassigned — its execution already
   * happened (or its cycle already ended).
   */
  async reassignRework(
    reworkId: string,
    input: { vendorId: string; reason: string },
    actor: ReworkActor,
  ): Promise<any> {
    if (actor.role !== "ADMIN") {
      throw new AuthorizationError(
        "Only an admin may reassign a rework record",
      );
    }
    const reason = (input.reason ?? "").trim();
    if (!reason) {
      throw new ValidationError(
        "Reassigning a rework record requires a recorded reason",
      );
    }
    return prisma.$transaction(async (tx) => {
      const { rework, production } = await lockRework(tx, reworkId);
      if (!["REQUESTED", "IN_PROGRESS"].includes(rework.status)) {
        throw invalidTransition(rework, "be reassigned");
      }
      const target = await tx.vendor.findUnique({
        where: { id: input.vendorId },
        select: { id: true },
      });
      if (!target) throw new NotFoundError("Vendor");
      if (input.vendorId === rework.assignedVendorId) {
        throw new ValidationError(
          "The rework is already assigned to this vendor",
        );
      }
      const history = Array.isArray(rework.assignmentHistory)
        ? [...rework.assignmentHistory]
        : [];
      history.push({
        fromVendorId: rework.assignedVendorId,
        toVendorId: input.vendorId,
        actorId: actor.userId,
        reason,
        at: new Date().toISOString(),
      });
      const updated = await tx.reworkRecord.update({
        where: { id: reworkId },
        data: {
          assignedVendorId: input.vendorId,
          assignmentHistory: history as any,
        },
      });
      await recordProductionEvent(tx, {
        actor,
        action: "REWORK_REASSIGNED",
        ...eventLinkage(rework, production),
        details: {
          fromVendorId: rework.assignedVendorId,
          toVendorId: input.vendorId,
        },
      });
      return updated;
    });
  }

  /**
   * Read one rework record, projected per role:
   * - ADMIN: the full record.
   * - VENDOR (the current assignee only): the execution context —
   *   reason, defect, required work, quantities, lifecycle —
   *   without the analytic fault-attribution label, the
   *   assignment history's actor identities, or any money field
   *   (none exists on this record by design).
   * Everyone else is refused.
   */
  async getRework(reworkId: string, actor: ReworkActor): Promise<any> {
    const rework = await prisma.reworkRecord.findUnique({
      where: { id: reworkId },
    });
    if (!rework) throw new NotFoundError("Rework Record");
    if (actor.role === "ADMIN") return rework;
    if (actor.role === "VENDOR") {
      const vendor = await prisma.vendor.findUnique({
        where: { userId: actor.userId },
        select: { id: true },
      });
      if (!vendor || vendor.id !== rework.assignedVendorId) {
        throw new AuthorizationError(
          "This rework is not assigned to your vendor account",
        );
      }
      return projectReworkForVendor(rework);
    }
    throw new AuthorizationError(
      "You do not have access to this rework record",
    );
  }

  /** All rework records of one production run, same projections. */
  async listForProduction(
    productionId: string,
    actor: ReworkActor,
  ): Promise<any[]> {
    const production = await prisma.production.findUnique({
      where: { id: productionId },
      select: { id: true, vendorId: true },
    });
    if (!production) throw new NotFoundError("Production");
    const rows = await prisma.reworkRecord.findMany({
      where: { productionId },
      orderBy: { createdAt: "asc" },
    });
    if (actor.role === "ADMIN") return rows;
    if (actor.role === "VENDOR") {
      const vendor = await prisma.vendor.findUnique({
        where: { userId: actor.userId },
        select: { id: true },
      });
      if (!vendor) {
        throw new AuthorizationError(
          "You do not have access to this production",
        );
      }
      return rows
        .filter((row: any) => row.assignedVendorId === vendor.id)
        .map(projectReworkForVendor);
    }
    throw new AuthorizationError(
      "You do not have access to this production",
    );
  }
}

/** The vendor execution projection: everything the executing
 * vendor needs about THIS rework, nothing about anyone else. */
export function projectReworkForVendor(rework: any) {
  return {
    id: rework.id,
    decisionId: rework.decisionId,
    productionId: rework.productionId,
    poId: rework.poId,
    orderId: rework.orderId,
    status: rework.status,
    cycle: rework.cycle,
    reason: rework.reason,
    defectType: rework.defectType,
    requiredWork: rework.requiredWork,
    affectedQuantity: rework.affectedQuantity,
    affectedScope: rework.affectedScope,
    quantityUnit: rework.quantityUnit,
    producedQuantity: rework.producedQuantity,
    defectiveQuantity: rework.defectiveQuantity,
    requiredQuantity: rework.requiredQuantity,
    reworkedQuantity: rework.reworkedQuantity,
    acceptedQuantity: rework.acceptedQuantity,
    rejectedQuantity: rework.rejectedQuantity,
    assignedVendorId: rework.assignedVendorId,
    startedAt: rework.startedAt,
    completedAt: rework.completedAt,
    completionEvidenceRef: rework.completionEvidenceRef,
    reinspectionId: rework.reinspectionId,
    reinspectedAt: rework.reinspectedAt,
    closedAt: rework.closedAt,
    createdAt: rework.createdAt,
  };
}

export const reworkService = new ReworkService();
