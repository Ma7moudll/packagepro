import { AuditAction } from "@prisma/client";
import { NotFoundError, ValidationError } from "../../utils/errors";

/**
 * Mission Stage 5B (D7) — the unified production & sample event
 * foundation.
 *
 * Vehicle decision (Step-0 audit, PHASE-5B-D6-D7-CLOSURE.md): the
 * EXISTING AuditLog carries an event in full — userId is the actor
 * (a real user FK), action is the event type, resource names the
 * subject entity in the house "<kind>:<id>" shape, details is a
 * JSON document holding the entity linkage (order / PO /
 * production run / sample / vendor), the actor's role AT EMISSION
 * TIME (a User row's role can change later; an audit trail must
 * remember the role the actor acted with), and safe structured
 * metadata, and success marks the outcome. No new table and no
 * new column were needed; the only schema gap was the AuditAction
 * enum, extended additively by migration
 * 20261207190000_production_sample_event_actions.
 *
 * Rules enforced here, for every caller:
 * - The action must be on the allowlist below. There is no
 *   free-form event type.
 * - The actor is resolved by the CALLER from the authenticated
 *   request and passed in as data; nothing in this module reads
 *   actor identity from a request body.
 * - Metadata is hygiene-checked: a key naming money, secrets or
 *   credentials (price / cost / margin / secret / token /
 *   password / iban / card), at any depth, refuses the write.
 *   Event payloads never carry customer prices, another vendor's
 *   data, or full sensitive message content — summaries only.
 * - Writes go through the caller's transaction client (`db`), so
 *   an event exists if and only if the operation it records
 *   committed. A failed operation emits no success event. This
 *   module never swallows a write failure (contrast the auth
 *   AuditLogService, which is fire-and-forget by design and is
 *   therefore NOT used here).
 * - Events are append-only: this module exposes no update or
 *   delete path, and no route mutates an event row.
 */
export const PRODUCTION_EVENT_ACTIONS = [
  "PRODUCTION_STARTED",
  "PRODUCTION_PROGRESS_UPDATED",
  "PRODUCTION_STATUS_CHANGED",
  "SAMPLE_UPLOADED",
  "SAMPLE_SUBMITTED",
  "SAMPLE_APPROVED",
  "SAMPLE_REJECTED",
  "SAMPLE_SUPERSEDED",
  "VENDOR_COMMUNICATION_RECORDED",
  // Mission Stage 5C: QA inspection / quality-decision actions,
  // written only by the QA service through this module, inside
  // the transaction of the operation they record.
  "QA_INSPECTION_CREATED",
  "QA_CHECKLIST_SAVED",
  "QA_INSPECTION_SUBMITTED",
  "QUALITY_DECISION_CREATED",
  "QA_CONDITIONAL_ACCEPTANCE_RECORDED",
  "QA_CUSTOMER_APPROVAL_RECORDED",
  "QA_APPROVED",
  "QA_REJECTED",
  "PRODUCTION_COMPLETED",
  "ORDER_READY_FOR_SHIPPING",
  // Mission Stage 5D: the rework workflow's transitions, written
  // only by the rework/QA services through this module, inside
  // the transaction of the operation they record. The
  // re-inspection's own creation/submission/decision ride the
  // Stage-5C QA actions above — no duplicate event vocabulary
  // for the same act.
  "REWORK_REQUESTED",
  "REWORK_REASSIGNED",
  "REWORK_STARTED",
  "REWORK_COMPLETED",
  "REWORK_ACCEPTED",
  "REWORK_REJECTED",
  "REWORK_REOPENED",
] as const;

export type ProductionEventAction =
  (typeof PRODUCTION_EVENT_ACTIONS)[number];

const FORBIDDEN_METADATA_KEY =
  /(price|cost|margin|secret|password|passwd|token|iban|card)/i;

function assertSafeMetadata(value: unknown, path: string): void {
  if (Array.isArray(value)) {
    value.forEach((entry, i) => assertSafeMetadata(entry, `${path}[${i}]`));
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, entry] of Object.entries(value)) {
      if (FORBIDDEN_METADATA_KEY.test(key)) {
        throw new ValidationError(
          `Production event metadata may not carry '${key}' (${path})`,
        );
      }
      assertSafeMetadata(entry, `${path}.${key}`);
    }
  }
}

export interface ProductionEventActor {
  userId: string;
  role: string;
}

export interface ProductionEventInput {
  actor: ProductionEventActor;
  action: ProductionEventAction;
  orderId: string;
  poId?: string | null;
  productionId?: string | null;
  sampleId?: string | null;
  inspectionId?: string | null;
  decisionId?: string | null;
  reworkId?: string | null;
  vendorId?: string | null;
  details?: Record<string, unknown>;
}

function resourceFor(input: ProductionEventInput): string {
  if (input.decisionId) return `quality-decision:${input.decisionId}`;
  if (input.inspectionId) return `quality-inspection:${input.inspectionId}`;
  if (input.reworkId) return `rework:${input.reworkId}`;
  if (input.sampleId) return `sample:${input.sampleId}`;
  if (input.productionId) return `production:${input.productionId}`;
  if (input.poId) return `purchase-order:${input.poId}`;
  if (input.vendorId) return `vendor:${input.vendorId}`;
  return `order:${input.orderId}`;
}

/**
 * Record one event inside the caller's transaction. Throws on an
 * unlisted action or unsafe metadata, which rolls the caller's
 * operation back with it — an operation that cannot be audited
 * does not silently succeed unaudited.
 */
export async function recordProductionEvent(
  db: any,
  input: ProductionEventInput,
): Promise<any> {
  if (!PRODUCTION_EVENT_ACTIONS.includes(input.action)) {
    throw new ValidationError(
      `Production event action '${input.action}' is not on the allowlist`,
    );
  }
  assertSafeMetadata(input.details ?? {}, "details");
  // Caller details are spread FIRST: the linkage keys below are
  // authoritative and cannot be overridden by metadata.
  const details = {
    kind: "production-event",
    ...(input.details ?? {}),
    actorRole: input.actor.role,
    orderId: input.orderId,
    poId: input.poId ?? null,
    productionId: input.productionId ?? null,
    sampleId: input.sampleId ?? null,
    inspectionId: input.inspectionId ?? null,
    decisionId: input.decisionId ?? null,
    reworkId: input.reworkId ?? null,
    vendorId: input.vendorId ?? null,
  };
  return db.auditLog.create({
    data: {
      userId: input.actor.userId,
      action: input.action as AuditAction,
      resource: resourceFor(input),
      details: details as any,
      ipAddress: "unknown",
      userAgent: "unknown",
      success: true,
    },
  });
}

export interface ProductionEventView {
  id: string;
  action: string;
  actorUserId: string;
  actorRole: string | null;
  createdAt: Date;
  orderId: string | null;
  poId: string | null;
  productionId: string | null;
  sampleId: string | null;
  inspectionId: string | null;
  decisionId: string | null;
  reworkId: string | null;
  vendorId: string | null;
  details: Record<string, unknown>;
}

const STANDARD_DETAIL_KEYS = new Set([
  "kind",
  "actorRole",
  "orderId",
  "poId",
  "productionId",
  "sampleId",
  "inspectionId",
  "decisionId",
  "reworkId",
  "vendorId",
]);

export function projectProductionEvent(row: any): ProductionEventView {
  const details = (row?.details ?? {}) as Record<string, unknown>;
  const rest: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(details)) {
    if (!STANDARD_DETAIL_KEYS.has(key)) rest[key] = value;
  }
  return {
    id: row.id,
    action: row.action,
    actorUserId: row.userId,
    actorRole: (details.actorRole as string) ?? null,
    createdAt: row.createdAt,
    orderId: (details.orderId as string) ?? null,
    poId: (details.poId as string) ?? null,
    productionId: (details.productionId as string) ?? null,
    sampleId: (details.sampleId as string) ?? null,
    inspectionId: (details.inspectionId as string) ?? null,
    decisionId: (details.decisionId as string) ?? null,
    reworkId: (details.reworkId as string) ?? null,
    vendorId: (details.vendorId as string) ?? null,
    details: rest,
  };
}

export interface ProductionEventFilter {
  orderId?: string;
  poId?: string;
  productionId?: string;
  sampleId?: string;
  inspectionId?: string;
  decisionId?: string;
  reworkId?: string;
  /** Vendor-facing listings never include admin communication logs. */
  excludeCommunication?: boolean;
  limit?: number;
}

/**
 * List events by entity linkage. The linkage lives in the
 * details JSON (the AuditLog shape this codebase already uses),
 * so the query bounds by action + resource and the linkage match
 * is applied in memory over a capped window — an admin audit
 * surface, not a high-volume feed.
 */
export async function listProductionEvents(
  db: any,
  filter: ProductionEventFilter,
): Promise<ProductionEventView[]> {
  const actions = PRODUCTION_EVENT_ACTIONS.filter(
    (action) =>
      !(filter.excludeCommunication &&
        action === "VENDOR_COMMUNICATION_RECORDED"),
  );
  const resource = filter.decisionId
    ? `quality-decision:${filter.decisionId}`
    : filter.inspectionId
      ? `quality-inspection:${filter.inspectionId}`
      : filter.reworkId
        ? `rework:${filter.reworkId}`
        : filter.productionId
        ? `production:${filter.productionId}`
        : filter.sampleId
          ? `sample:${filter.sampleId}`
          : filter.poId
            ? `purchase-order:${filter.poId}`
            : undefined;
  const rows = await db.auditLog.findMany({
    where: {
      action: { in: actions as unknown as AuditAction[] },
      ...(resource ? { resource } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  const matched = rows.filter((row: any) => {
    const details = (row?.details ?? {}) as Record<string, unknown>;
    if (filter.orderId && details.orderId !== filter.orderId) return false;
    if (filter.poId && details.poId !== filter.poId) return false;
    if (
      filter.productionId &&
      details.productionId !== filter.productionId &&
      // A production run's start event is written against the run
      // itself; sample events carry the run id in linkage too —
      // both are already covered by the equality above. Rows whose
      // resource is the run but whose linkage predates this stage
      // do not exist (the enum values are new), so no fallback is
      // needed.
      row.resource !== `production:${filter.productionId}`
    )
      return false;
    if (filter.sampleId && details.sampleId !== filter.sampleId)
      return false;
    if (filter.inspectionId && details.inspectionId !== filter.inspectionId)
      return false;
    if (filter.decisionId && details.decisionId !== filter.decisionId)
      return false;
    if (filter.reworkId && details.reworkId !== filter.reworkId) return false;
    return true;
  });
  return matched
    .slice(0, filter.limit ?? 100)
    .map(projectProductionEvent);
}

export const VENDOR_COMMUNICATION_CHANNELS = [
  "whatsapp",
  "email",
  "phone",
  "in_person",
] as const;

export type VendorCommunicationChannel =
  (typeof VENDOR_COMMUNICATION_CHANNELS)[number];

export interface VendorCommunicationInput {
  channel: VendorCommunicationChannel;
  vendorId: string;
  poId?: string | null;
  productionId?: string | null;
  summary: string;
  evidenceRef?: string | null;
  occurredAt?: Date | null;
}

/**
 * Record an admin's manual log of an off-system vendor
 * communication (WhatsApp / email / phone / in person). This is
 * a LOG ENTRY, not an integration: nothing is sent anywhere. The
 * actor is the authenticated admin; the vendor and the linked
 * PO / production run are validated against stored truth — a PO
 * that belongs to another vendor, or a run that belongs to
 * another vendor, refuses the record.
 */
export async function recordVendorCommunication(
  db: any,
  actor: ProductionEventActor,
  input: VendorCommunicationInput,
): Promise<any> {
  if (!VENDOR_COMMUNICATION_CHANNELS.includes(input.channel)) {
    throw new ValidationError(
      `Communication channel '${input.channel}' is not supported`,
    );
  }
  const summary = (input.summary ?? "").trim();
  if (!summary) {
    throw new ValidationError("A communication summary is required");
  }
  const vendor = await db.vendor.findUnique({
    where: { id: input.vendorId },
    select: { id: true },
  });
  if (!vendor) throw new NotFoundError("Vendor");

  let orderId: string | null = null;
  let resolvedPoId: string | null = input.poId ?? null;
  if (input.poId) {
    const po = await db.purchaseOrder.findUnique({
      where: { id: input.poId },
      select: { id: true, orderId: true, vendorId: true },
    });
    if (!po) throw new NotFoundError("Purchase Order");
    if (po.vendorId !== input.vendorId) {
      throw new ValidationError(
        "The purchase order belongs to a different vendor",
      );
    }
    orderId = po.orderId;
  }
  if (input.productionId) {
    const production = await db.production.findUnique({
      where: { id: input.productionId },
      select: { id: true, poId: true, vendorId: true },
    });
    if (!production) throw new NotFoundError("Production");
    if (production.vendorId !== input.vendorId) {
      throw new ValidationError(
        "The production run belongs to a different vendor",
      );
    }
    if (input.poId && production.poId !== input.poId) {
      throw new ValidationError(
        "The production run belongs to a different purchase order",
      );
    }
    resolvedPoId = production.poId;
    if (!input.poId) {
      const po = await db.purchaseOrder.findUnique({
        where: { id: production.poId },
        select: { orderId: true },
      });
      orderId = po?.orderId ?? null;
    }
  }
  if (!orderId) {
    throw new ValidationError(
      "A communication record must link a purchase order or a production run",
    );
  }

  return recordProductionEvent(db, {
    actor,
    action: "VENDOR_COMMUNICATION_RECORDED",
    orderId,
    poId: resolvedPoId,
    productionId: input.productionId ?? null,
    vendorId: input.vendorId,
    details: {
      channel: input.channel,
      summary,
      evidenceRef: input.evidenceRef ?? null,
      occurredAt: (input.occurredAt ?? new Date()).toISOString(),
      manualLog: true,
    },
  });
}
