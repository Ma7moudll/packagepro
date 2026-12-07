import { prisma } from "../../lib/prisma";
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../../utils/errors";
import { ERROR_REASONS } from "../../utils/error-reasons";
import { recordProductionEvent } from "../production-events/production-event.service";
import {
  applyOrderFulfilmentDerivation,
  conditionTextHash,
  unapprovedProductConditions,
  type QACondition,
} from "./order-fulfilment";

/**
 * Mission Stage 5C — the production QA workflow.
 *
 * This file REPLACES the dead QAService that lived here before
 * (a completeQA with no route and no caller, a six-boolean
 * checklist that was never persisted, and an unconditional
 * single-PO order write to ready_to_ship). Nothing imported the
 * old class; the six booleans survive as the v1 checklist
 * definition below so no designed check is lost.
 *
 * What lives here now:
 * - QualityInspection: a durable, append-only inspection record
 *   per production run. The checklist definition is snapshotted
 *   onto the record; per-item results are stored on it. A new
 *   inspection never overwrites a prior one — it chains through
 *   previousInspectionId.
 * - QualityDecision (D2): one disposition per inspection, final
 *   at creation. Stored outcomes are PASSED /
 *   CONDITIONALLY_ACCEPTED / REWORK_REQUIRED / REJECTED;
 *   PENDING_INSPECTION is the derived pre-decision state of a
 *   submitted inspection (see order-fulfilment.ts), never a
 *   stored decision.
 * - D3 conditional acceptance: a product-affecting condition
 *   blocks completion until a QualityCustomerApproval binds this
 *   decision + this condition id + the sha256 of the condition's
 *   exact text. Internal-only conditions need no customer
 *   approval.
 * - completeQA: the completion path, wired to a real route.
 *   Three states stay distinct — production work finished (the
 *   run sits in quality_review, completedAt stamped by the
 *   progress flow), QA approved (the QualityDecision), and
 *   ready_for_shipping (the D1-derived order status).
 * - D9: a REWORK_REQUIRED decision opens a ReworkRecord in the
 *   same transaction (metrics only — no money lives there).
 *
 * Roles: UserRole has no QA role in this codebase, so every QA
 * write is ADMIN-only (the route enforces it and so does this
 * service — a vendor can never approve the quality of their own
 * production). The actor is always the authenticated caller;
 * nothing here reads an actor from a request body.
 */

export const QA_CHECKLIST_V1 = {
  version: "qa-checklist-v1",
  items: [
    { key: "dimensional_accuracy", label: "Dimensional accuracy", kind: "boolean", required: true },
    { key: "material_quality", label: "Material quality", kind: "boolean", required: true },
    { key: "print_quality", label: "Print quality", kind: "boolean", required: true },
    { key: "color_accuracy", label: "Colour accuracy", kind: "boolean", required: true },
    { key: "finish_quality", label: "Finish quality", kind: "boolean", required: true },
    { key: "packaging", label: "Packaging", kind: "boolean", required: true },
  ],
} as const;

export type QAItemResultValue = "pass" | "fail" | "na";

export interface QAItemInput {
  key: string;
  result?: QAItemResultValue | null;
  note?: string | null;
  evidenceRef?: string | null;
}

export interface QAActor {
  userId: string;
  role: string;
}

const ITEM_RESULTS = new Set(["pass", "fail", "na"]);

function assertAdmin(actor: QAActor): void {
  if (actor.role !== "ADMIN") {
    throw new AuthorizationError(
      "Only an admin may record or decide production quality",
    );
  }
}

/** Build the stored item rows for a checklist definition from
 * caller-supplied results. Stored rows are always complete (one
 * per definition item); an unrecorded item carries result null.
 * Caller rows are never mutated or stored by reference. */
function buildItems(
  definition: typeof QA_CHECKLIST_V1,
  supplied: QAItemInput[] | undefined,
  actor: QAActor,
): any[] {
  const byKey = new Map<string, QAItemInput>();
  for (const item of supplied ?? []) {
    if (!definition.items.some((d) => d.key === item.key)) {
      throw new ValidationError(`Unknown checklist item '${item.key}'`);
    }
    if (item.result != null && !ITEM_RESULTS.has(item.result)) {
      throw new ValidationError(
        `Checklist item '${item.key}' has an invalid result '${item.result}'`,
      );
    }
    byKey.set(item.key, item);
  }
  const now = new Date().toISOString();
  return definition.items.map((def) => {
    const given = byKey.get(def.key);
    return {
      key: def.key,
      result: given?.result ?? null,
      note: given?.note ?? null,
      evidenceRef: given?.evidenceRef ?? null,
      recordedById: given && given.result != null ? actor.userId : null,
      recordedAt: given && given.result != null ? now : null,
    };
  });
}

function missingRequiredResults(inspection: any): string[] {
  const definition = (inspection.checklistDefinition ?? {}) as {
    items?: Array<{ key: string; required?: boolean }>;
  };
  const results = new Map(
    (Array.isArray(inspection.items) ? inspection.items : []).map(
      (item: any) => [item.key, item.result],
    ),
  );
  return (definition.items ?? [])
    .filter((def) => def.required && results.get(def.key) == null)
    .map((def) => def.key);
}

/** Lock order → PO → production (the house lock order) and load
 * the run with its PO + order inside the caller's transaction. */
async function lockRun(tx: any, productionId: string): Promise<any> {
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
  return tx.production.findUniqueOrThrow({
    where: { id: productionId },
    include: { purchaseOrder: { include: { order: true } } },
  });
}

function eventLinkage(production: any) {
  return {
    orderId: production.purchaseOrder.orderId,
    poId: production.poId,
    productionId: production.id,
    vendorId: production.vendorId,
  };
}

export class QAService {
  /**
   * Create a DRAFT inspection for a run. The run must be in an
   * inspectable stage (in production, in sample production, or
   * awaiting quality review). The new record chains to the run's
   * latest prior inspection and, when that inspection's decision
   * required rework, closes the rework record's re-inspection
   * link (D9) in the same transaction.
   */
  async createInspection(
    productionId: string,
    input: {
      items?: QAItemInput[];
      notes?: string | null;
      evidenceRefs?: string[];
    },
    actor: QAActor,
  ): Promise<any> {
    assertAdmin(actor);
    return prisma.$transaction(async (tx) => {
      const production = await lockRun(tx, productionId);
      if (
        !["in_progress", "sample_production", "quality_review"].includes(
          production.status,
        )
      ) {
        throw new ConflictError(
          `Production run in status '${production.status}' cannot be inspected`,
        );
      }
      const prior = await tx.qualityInspection.findMany({
        where: { productionId },
        orderBy: { createdAt: "desc" },
      });
      const previous = prior[0] ?? null;
      const items = buildItems(QA_CHECKLIST_V1, input.items, actor);
      const inspection = await tx.qualityInspection.create({
        data: {
          productionId,
          poId: production.poId,
          orderId: production.purchaseOrder.orderId,
          inspectorId: actor.userId,
          status: "DRAFT",
          checklistVersion: QA_CHECKLIST_V1.version,
          checklistDefinition: QA_CHECKLIST_V1 as any,
          items: items as any,
          notes: input.notes ?? null,
          evidenceRefs: input.evidenceRefs ?? [],
          previousInspectionId: previous?.id ?? null,
        },
      });
      const linkage = { ...eventLinkage(production), inspectionId: inspection.id };
      await recordProductionEvent(tx, {
        actor,
        action: "QA_INSPECTION_CREATED",
        ...linkage,
        details: {
          checklistVersion: QA_CHECKLIST_V1.version,
          previousInspectionId: previous?.id ?? null,
        },
      });
      if (input.items && input.items.length > 0) {
        await recordProductionEvent(tx, {
          actor,
          action: "QA_CHECKLIST_SAVED",
          ...linkage,
          details: { via: "create" },
        });
      }
      // D9: a follow-up inspection closes the open rework
      // record's re-inspection link for the decision that
      // required the rework.
      if (previous) {
        const openRework = await tx.reworkRecord.findFirst({
          where: { productionId, reinspectionId: null },
          orderBy: { createdAt: "desc" },
        });
        if (openRework) {
          const openingDecision = await tx.qualityDecision.findUnique({
            where: { id: openRework.decisionId },
            select: { inspectionId: true },
          });
          if (openingDecision?.inspectionId === previous.id) {
            await tx.reworkRecord.update({
              where: { id: openRework.id },
              data: {
                reinspectionId: inspection.id,
                reinspectedAt: new Date(),
              },
            });
          }
        }
      }
      return inspection;
    });
  }

  /** Replace the item results of a DRAFT inspection. A submitted
   * inspection is immutable — corrections are a new inspection. */
  async updateInspectionItems(
    inspectionId: string,
    items: QAItemInput[],
    actor: QAActor,
  ): Promise<any> {
    assertAdmin(actor);
    return prisma.$transaction(async (tx) => {
      const probe = await tx.qualityInspection.findUnique({
        where: { id: inspectionId },
        select: { productionId: true },
      });
      if (!probe) throw new NotFoundError("Quality Inspection");
      const production = await lockRun(tx, probe.productionId);
      const inspection = await tx.qualityInspection.findUniqueOrThrow({
        where: { id: inspectionId },
      });
      if (inspection.productionId !== production.id) {
        throw new ConflictError(
          "Inspection does not belong to the locked production run",
        );
      }
      if (inspection.status !== "DRAFT") {
        throw new ConflictError(
          "A submitted inspection cannot be edited; create a new inspection",
        );
      }
      const updated = await tx.qualityInspection.update({
        where: { id: inspectionId },
        data: { items: buildItems(QA_CHECKLIST_V1, items, actor) as any },
      });
      await recordProductionEvent(tx, {
        actor,
        action: "QA_CHECKLIST_SAVED",
        ...eventLinkage(production),
        inspectionId,
        details: { via: "update" },
      });
      return updated;
    });
  }

  /** Submit a DRAFT inspection for decision. Every required
   * checklist item must carry a recorded result first. */
  async submitInspection(inspectionId: string, actor: QAActor): Promise<any> {
    assertAdmin(actor);
    return prisma.$transaction(async (tx) => {
      const probe = await tx.qualityInspection.findUnique({
        where: { id: inspectionId },
        select: { productionId: true },
      });
      if (!probe) throw new NotFoundError("Quality Inspection");
      const production = await lockRun(tx, probe.productionId);
      const inspection = await tx.qualityInspection.findUniqueOrThrow({
        where: { id: inspectionId },
      });
      if (inspection.productionId !== production.id) {
        throw new ConflictError(
          "Inspection does not belong to the locked production run",
        );
      }
      if (inspection.status !== "DRAFT") {
        throw new ConflictError("Inspection was already submitted");
      }
      const missing = missingRequiredResults(inspection);
      if (missing.length > 0) {
        throw new ValidationError(
          `QA checklist is incomplete: no recorded result for ${missing.join(", ")}`,
          undefined,
          ERROR_REASONS.QA_INSPECTION_INCOMPLETE,
        );
      }
      const updated = await tx.qualityInspection.update({
        where: { id: inspectionId },
        data: { status: "SUBMITTED", submittedAt: new Date() },
      });
      await recordProductionEvent(tx, {
        actor,
        action: "QA_INSPECTION_SUBMITTED",
        ...eventLinkage(production),
        inspectionId,
        details: {},
      });
      return updated;
    });
  }

  /**
   * Record the quality decision for one SUBMITTED inspection.
   * The decision is final at creation: this service exposes no
   * decision update or delete, the row's inspection link is
   * unique, and a second decision for the same inspection is
   * refused — a correction is a new inspection + a new decision.
   */
  async recordDecision(
    inspectionId: string,
    input: {
      disposition: string;
      reason?: string | null;
      conditions?: Array<{ text: string; affectsDeliveredProduct: boolean }>;
      rework?: {
        affectedQuantity?: number | null;
        affectedScope?: string | null;
      };
    },
    actor: QAActor,
  ): Promise<any> {
    assertAdmin(actor);
    const DECIDABLE = [
      "PASSED",
      "CONDITIONALLY_ACCEPTED",
      "REWORK_REQUIRED",
      "REJECTED",
    ];
    if (!DECIDABLE.includes(input.disposition)) {
      throw new ValidationError(
        `'${input.disposition}' is not a decision outcome (PENDING_INSPECTION is the pre-decision state, not a decision)`,
      );
    }
    if (
      input.disposition !== "PASSED" &&
      !(input.reason ?? "").trim()
    ) {
      throw new ValidationError(
        `A ${input.disposition} decision requires a recorded reason`,
      );
    }
    let conditions: QACondition[] | null = null;
    if (input.disposition === "CONDITIONALLY_ACCEPTED") {
      if (!input.conditions || input.conditions.length === 0) {
        throw new ValidationError(
          "A conditional acceptance requires at least one recorded condition",
        );
      }
      conditions = input.conditions.map((condition, index) => {
        if (!(condition.text ?? "").trim()) {
          throw new ValidationError("A condition may not be empty");
        }
        if (typeof condition.affectsDeliveredProduct !== "boolean") {
          throw new ValidationError(
            "Every condition must state whether it affects the delivered product",
          );
        }
        return {
          id: `c${index + 1}`,
          text: condition.text,
          affectsDeliveredProduct: condition.affectsDeliveredProduct,
        };
      });
    } else if (input.conditions && input.conditions.length > 0) {
      throw new ValidationError(
        "Conditions may only be recorded on a conditional acceptance",
      );
    }
    return prisma.$transaction(async (tx) => {
      const probe = await tx.qualityInspection.findUnique({
        where: { id: inspectionId },
        select: { productionId: true },
      });
      if (!probe) throw new NotFoundError("Quality Inspection");
      const production = await lockRun(tx, probe.productionId);
      const inspection = await tx.qualityInspection.findUniqueOrThrow({
        where: { id: inspectionId },
      });
      if (inspection.productionId !== production.id) {
        throw new ConflictError(
          "Inspection does not belong to the locked production run",
        );
      }
      if (inspection.status !== "SUBMITTED") {
        throw new ConflictError(
          "Only a submitted inspection can receive a quality decision",
        );
      }
      const existing = await tx.qualityDecision.findUnique({
        where: { inspectionId },
      });
      if (existing) {
        throw new ConflictError(
          "This inspection already has a final quality decision; a correction requires a new inspection",
        );
      }
      const decision = await tx.qualityDecision.create({
        data: {
          inspectionId,
          productionId: production.id,
          poId: production.poId,
          orderId: production.purchaseOrder.orderId,
          disposition: input.disposition,
          decidedById: actor.userId,
          decidedByRole: actor.role,
          reason: input.reason ?? null,
          conditions: conditions as any,
        },
      });
      const linkage = {
        ...eventLinkage(production),
        inspectionId,
        decisionId: decision.id,
      };
      await recordProductionEvent(tx, {
        actor,
        action: "QUALITY_DECISION_CREATED",
        ...linkage,
        details: { disposition: input.disposition },
      });
      if (input.disposition === "PASSED") {
        await recordProductionEvent(tx, {
          actor,
          action: "QA_APPROVED",
          ...linkage,
          details: {},
        });
      } else if (input.disposition === "REJECTED") {
        await recordProductionEvent(tx, {
          actor,
          action: "QA_REJECTED",
          ...linkage,
          details: {},
        });
      } else if (input.disposition === "CONDITIONALLY_ACCEPTED") {
        await recordProductionEvent(tx, {
          actor,
          action: "QA_CONDITIONAL_ACCEPTANCE_RECORDED",
          ...linkage,
          details: {
            conditionCount: conditions?.length ?? 0,
            productAffectingCount: (conditions ?? []).filter(
              (c) => c.affectsDeliveredProduct,
            ).length,
          },
        });
      }
      if (input.disposition === "REWORK_REQUIRED") {
        // D9: the rework metrics record opens in the same
        // transaction as its decision. Metrics only — no money
        // is read or written here.
        const affectedQuantity = input.rework?.affectedQuantity ?? null;
        if (
          affectedQuantity !== null &&
          (!Number.isInteger(affectedQuantity) || affectedQuantity < 0)
        ) {
          throw new ValidationError(
            "Rework affected quantity must be a non-negative integer when recorded",
          );
        }
        await tx.reworkRecord.create({
          data: {
            decisionId: decision.id,
            productionId: production.id,
            poId: production.poId,
            orderId: production.purchaseOrder.orderId,
            reason: input.reason as string,
            affectedQuantity,
            affectedScope: input.rework?.affectedScope ?? null,
            decidedAt: new Date(),
            reinspectionId: null,
            reinspectedAt: null,
          },
        });
      }
      // A blocking decision can change the multi-PO aggregate
      // (D1) — re-derive inside this transaction.
      await applyOrderFulfilmentDerivation(
        tx,
        production.purchaseOrder.orderId,
      );
      return decision;
    });
  }

  /**
   * Record a customer's approval of ONE product-affecting
   * condition (D3). Two traceable paths, both real:
   * - the order's own customer, authenticated (channel 'portal');
   * - an admin recording an off-system approval (channel
   *   admin_recorded_*), which REQUIRES an evidence reference —
   *   a bare note is not an approval.
   * The approval binds this decision, this condition id, and the
   * sha256 of the condition's exact text on this decision.
   */
  async recordCustomerApproval(
    decisionId: string,
    conditionId: string,
    input: { channel?: string; evidenceRef?: string | null },
    actor: QAActor,
  ): Promise<any> {
    return prisma.$transaction(async (tx) => {
      const probe = await tx.qualityDecision.findUnique({
        where: { id: decisionId },
        select: { productionId: true },
      });
      if (!probe) throw new NotFoundError("Quality Decision");
      const production = await lockRun(tx, probe.productionId);
      const decision = await tx.qualityDecision.findUniqueOrThrow({
        where: { id: decisionId },
        include: { order: { include: { customer: true } } },
      });
      if (decision.productionId !== production.id) {
        throw new ConflictError(
          "Decision does not belong to the locked production run",
        );
      }
      if (decision.disposition !== "CONDITIONALLY_ACCEPTED") {
        throw new ConflictError(
          "Customer approvals only exist on a conditional acceptance",
        );
      }
      const conditions = Array.isArray(decision.conditions)
        ? (decision.conditions as QACondition[])
        : [];
      const condition = conditions.find((c) => c.id === conditionId);
      if (!condition) throw new NotFoundError("Condition");
      if (!condition.affectsDeliveredProduct) {
        throw new ValidationError(
          "Internal-only conditions do not take a customer approval",
        );
      }
      const customerUserId = decision.order.customer.userId;
      let channel: string;
      if (actor.role === "CUSTOMER") {
        if (actor.userId !== customerUserId) {
          throw new AuthorizationError(
            "Only this order's customer can approve its conditions",
          );
        }
        channel = "portal";
      } else if (actor.role === "ADMIN") {
        const allowed = [
          "admin_recorded_whatsapp",
          "admin_recorded_email",
          "admin_recorded_phone",
        ];
        if (!input.channel || !allowed.includes(input.channel)) {
          throw new ValidationError(
            "An admin-recorded approval must name its channel (admin_recorded_whatsapp / admin_recorded_email / admin_recorded_phone)",
          );
        }
        if (!(input.evidenceRef ?? "").trim()) {
          throw new ValidationError(
            "An admin-recorded approval requires an evidence reference — a bare note is not an approval",
          );
        }
        channel = input.channel;
      } else {
        throw new AuthorizationError(
          "Only the order's customer or an admin can record a customer approval",
        );
      }
      const hash = conditionTextHash(condition.text);
      const existing = await tx.qualityCustomerApproval.findFirst({
        where: { decisionId, conditionId },
      });
      if (existing) {
        if (existing.conditionTextHash === hash) return existing;
        throw new ConflictError(
          "This condition already carries an approval for different wording; a new approval is required",
        );
      }
      const approval = await tx.qualityCustomerApproval.create({
        data: {
          decisionId,
          inspectionId: decision.inspectionId,
          conditionId,
          conditionTextHash: hash,
          customerUserId,
          recordedById: actor.userId,
          channel,
          evidenceRef: input.evidenceRef ?? null,
        },
      });
      await recordProductionEvent(tx, {
        actor,
        action: "QA_CUSTOMER_APPROVAL_RECORDED",
        ...eventLinkage(production),
        inspectionId: decision.inspectionId,
        decisionId,
        details: { conditionId, channel, conditionTextHash: hash },
      });
      return approval;
    });
  }

  /**
   * The completion path (a real route calls this). Atomic
   * preconditions, all inside one locked transaction:
   * - the run is in quality_review (production work finished);
   * - a SUBMITTED inspection exists for the run;
   * - its QualityDecision permits completion: PASSED, or
   *   CONDITIONALLY_ACCEPTED with every product-affecting
   *   condition customer-approved (D3);
   * Idempotent: a run already completed returns its current
   * state with no new decision, no new events, no drift.
   */
  async completeQA(productionId: string, actor: QAActor): Promise<any> {
    assertAdmin(actor);
    return prisma.$transaction(async (tx) => {
      const production = await lockRun(tx, productionId);
      const orderId = production.purchaseOrder.orderId;
      if (production.status === "completed") {
        const order = await tx.order.findUnique({
          where: { id: orderId },
          select: { status: true },
        });
        return {
          production,
          alreadyCompleted: true,
          orderStatus: order?.status ?? null,
        };
      }
      if (production.status !== "quality_review") {
        throw new ConflictError(
          `Production run in status '${production.status}' is not awaiting quality completion`,
          ERROR_REASONS.QA_DECISION_REQUIRED,
        );
      }
      const inspections = await tx.qualityInspection.findMany({
        where: { productionId, status: "SUBMITTED" },
        orderBy: { createdAt: "desc" },
      });
      const inspection = inspections[0];
      if (!inspection) {
        throw new ConflictError(
          "Production cannot complete: no submitted QA inspection exists for this run",
          ERROR_REASONS.QA_DECISION_REQUIRED,
        );
      }
      const decision = await tx.qualityDecision.findUnique({
        where: { inspectionId: inspection.id },
      });
      if (!decision) {
        throw new ConflictError(
          "Production cannot complete: the submitted inspection is still awaiting its quality decision (PENDING_INSPECTION)",
          ERROR_REASONS.QA_DECISION_REQUIRED,
        );
      }
      if (decision.disposition === "CONDITIONALLY_ACCEPTED") {
        const approvals = await tx.qualityCustomerApproval.findMany({
          where: { decisionId: decision.id },
        });
        const missing = unapprovedProductConditions(decision, approvals);
        if (missing.length > 0) {
          throw new ConflictError(
            `Production cannot complete: product-affecting condition(s) ${missing
              .map((c) => c.id)
              .join(", ")} still need the customer's recorded approval`,
            ERROR_REASONS.QA_CUSTOMER_APPROVAL_REQUIRED,
          );
        }
      } else if (decision.disposition !== "PASSED") {
        throw new ConflictError(
          `Production cannot complete: the quality decision is ${decision.disposition}`,
          ERROR_REASONS.QA_DECISION_REQUIRED,
        );
      }
      const updated = await tx.production.update({
        where: { id: productionId },
        data: { status: "completed" },
        include: { purchaseOrder: { include: { order: true } } },
      });
      const linkage = {
        ...eventLinkage(production),
        inspectionId: inspection.id,
        decisionId: decision.id,
      };
      await recordProductionEvent(tx, {
        actor,
        action: "PRODUCTION_COMPLETED",
        ...linkage,
        details: { disposition: decision.disposition },
      });
      const transition = await applyOrderFulfilmentDerivation(tx, orderId);
      if (transition?.to === "ready_to_ship") {
        await recordProductionEvent(tx, {
          actor,
          action: "ORDER_READY_FOR_SHIPPING",
          ...linkage,
          details: { fromStatus: transition.from },
        });
      }
      const order = await tx.order.findUnique({
        where: { id: orderId },
        select: { status: true },
      });
      return {
        production: updated,
        alreadyCompleted: false,
        orderStatus: order?.status ?? null,
      };
    });
  }

  /**
   * Read the QA state of one run, projected per role:
   * - ADMIN: everything.
   * - VENDOR (the run's assigned vendor only): item results and
   *   dispositions/conditions addressed to them; no inspector or
   *   decider identities, no inspection notes, no approval
   *   channels/evidence/customer identities (approvals project to
   *   a per-condition approved flag).
   * - CUSTOMER (the order's own customer only): the conditional
   *   decisions they may need to approve — disposition,
   *   conditions, and which already carry their approval. No
   *   inspection internals.
   */
  async getQAForProduction(productionId: string, actor: QAActor): Promise<any> {
    const production = await prisma.production.findUnique({
      where: { id: productionId },
      include: { purchaseOrder: { include: { order: { include: { customer: true } } } } },
    });
    if (!production) throw new NotFoundError("Production");
    const [inspections, decisions, rework] = await Promise.all([
      prisma.qualityInspection.findMany({
        where: { productionId },
        orderBy: { createdAt: "asc" },
      }),
      prisma.qualityDecision.findMany({
        where: { productionId },
        orderBy: { createdAt: "asc" },
      }),
      prisma.reworkRecord.findMany({
        where: { productionId },
        orderBy: { createdAt: "asc" },
      }),
    ]);
    const approvalRows = decisions.length
      ? await prisma.qualityCustomerApproval.findMany({
          where: { decisionId: { in: decisions.map((d: any) => d.id) } },
        })
      : [];
    if (actor.role === "ADMIN") {
      return { production, inspections, decisions, approvals: approvalRows, rework };
    }
    if (actor.role === "VENDOR") {
      const vendor = await prisma.vendor.findUnique({
        where: { userId: actor.userId },
        select: { id: true },
      });
      if (
        !vendor ||
        vendor.id !== production.vendorId ||
        vendor.id !== production.purchaseOrder.vendorId
      ) {
        throw new AuthorizationError(
          "You do not have access to this production",
        );
      }
      return {
        productionId,
        inspections: inspections.map((row: any) => ({
          id: row.id,
          status: row.status,
          checklistVersion: row.checklistVersion,
          items: row.items,
          evidenceRefs: row.evidenceRefs,
          previousInspectionId: row.previousInspectionId,
          submittedAt: row.submittedAt,
          createdAt: row.createdAt,
        })),
        decisions: decisions.map((row: any) => ({
          id: row.id,
          inspectionId: row.inspectionId,
          disposition: row.disposition,
          reason: row.reason,
          conditions: row.conditions,
          createdAt: row.createdAt,
        })),
        approvals: approvalRows.map((row: any) => ({
          decisionId: row.decisionId,
          conditionId: row.conditionId,
          approved: true,
        })),
        rework: rework.map((row: any) => ({
          id: row.id,
          decisionId: row.decisionId,
          reason: row.reason,
          affectedQuantity: row.affectedQuantity,
          affectedScope: row.affectedScope,
          decidedAt: row.decidedAt,
          reinspectedAt: row.reinspectedAt,
        })),
      };
    }
    if (actor.role === "CUSTOMER") {
      if (production.purchaseOrder.order.customer.userId !== actor.userId) {
        throw new AuthorizationError(
          "You do not have access to this order",
        );
      }
      return {
        productionId,
        decisions: decisions
          .filter((d: any) => d.disposition === "CONDITIONALLY_ACCEPTED")
          .map((row: any) => ({
            id: row.id,
            inspectionId: row.inspectionId,
            disposition: row.disposition,
            conditions: row.conditions,
            createdAt: row.createdAt,
            approvals: approvalRows
              .filter((a: any) => a.decisionId === row.id)
              .map((a: any) => ({ conditionId: a.conditionId, approved: true })),
          })),
      };
    }
    throw new AuthorizationError("You do not have access to this production");
  }
}

export const qaService = new QAService();

// Re-exported for tests and for the hash's single definition.
export { conditionTextHash };
