import { createHash } from "node:crypto";

/**
 * Mission Stage 5C (D1) — multi-PO order fulfilment derivation.
 *
 * Before this stage, a single PO's production/QA transitions wrote
 * the parent order's status directly (startProduction moved the
 * order to in_production; a completing run dragged the WHOLE order
 * to quality_check). With several POs per order that is wrong: one
 * PO's state is not the order's state.
 *
 * The rule (D1, approved): the SLOWEST OPEN PO governs. The order
 * status for the production segment is DERIVED from every PO's own
 * state — each PO's state derived only from its own run and its
 * own latest quality decision — through the priority table below.
 * It is never last-update-wins and never a single PO's projection.
 *
 * Per-PO states and the priority in which they govern the order
 * (first matching row wins; mapped onto the existing OrderStatus
 * values — no new order status was invented):
 *
 *   per-PO state          meaning                                   order status
 *   --------------------  ----------------------------------------  --------------
 *   quality_rejected      latest decision on the run is REJECTED    quality_check
 *   rework_required       latest decision is REWORK_REQUIRED        quality_check
 *   blocked               PO rejected and NOT superseded by a       quality_check
 *                         newer PO for its group (admin commercial
 *                         resolution outstanding)
 *   in_production         run in_progress / sample_production       in_production
 *   awaiting_production   PO confirmed, run not started             in_production
 *   in_quality_review     run is in quality_review, no blocking     quality_check
 *                         decision yet
 *   open                  PO draft / pending (not confirmed)        vendor_confirmed
 *   complete              run completed under a PASSED decision,    (only if ALL
 *                         or a CONDITIONALLY_ACCEPTED decision      non-excluded
 *                         whose product-affecting conditions are    POs complete)
 *                         all customer-approved                     ready_to_ship
 *   excluded              PO cancelled, or a rejected PO that a     (ignored)
 *                         newer PO in its group superseded
 *
 * quality_check is the holding state for every quality-blocked
 * row: the OrderStatus enum has no dedicated blocked value, and
 * quality_check already means "production finished or in QA
 * handling, not ready". A blocked (rejected, unreplaced) PO keeps
 * the order out of ready_to_ship until the admin resolves it
 * commercially — creating the replacement PO supersedes the
 * rejected one, which then drops to `excluded` and stops
 * governing. Below the blocking rows, work still outstanding
 * governs before QA handling (D1: the slowest open PO governs —
 * an order with one PO still producing is in_production even
 * when a sibling PO already sits in quality review).
 *
 * The derivation only governs the production segment of the order
 * lifecycle: applyOrderFulfilmentDerivation touches an order only
 * while its current status is vendor_confirmed, in_production,
 * quality_check or ready_to_ship. Orders that have shipped (or
 * were cancelled, or never reached vendor confirmation) are left
 * exactly as they are.
 */

export type POQualityState =
  | "excluded"
  | "blocked"
  | "open"
  | "awaiting_production"
  | "in_production"
  | "in_quality_review"
  | "rework_required"
  | "quality_rejected"
  | "complete";

export interface QACondition {
  id: string;
  text: string;
  affectsDeliveredProduct: boolean;
}

/** sha256 of a condition's exact text — the value a D3 customer
 * approval binds to. One definition, shared by the approval path,
 * the completion gate and this derivation. */
export function conditionTextHash(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** The product-affecting conditions of a decision that still lack
 * a matching customer approval (approval must name this decision,
 * this condition id, and the hash of the condition's exact current
 * text — an approval recorded against an earlier decision or an
 * earlier wording never matches). */
export function unapprovedProductConditions(
  decision: { id: string; conditions?: unknown },
  approvals: Array<{
    decisionId: string;
    conditionId: string;
    conditionTextHash: string;
  }>,
): QACondition[] {
  const conditions = Array.isArray(decision.conditions)
    ? (decision.conditions as QACondition[])
    : [];
  return conditions.filter(
    (condition) =>
      condition.affectsDeliveredProduct &&
      !approvals.some(
        (approval) =>
          approval.decisionId === decision.id &&
          approval.conditionId === condition.id &&
          approval.conditionTextHash === conditionTextHash(condition.text),
      ),
  );
}

export interface POFacts {
  po: { id: string; status: string; productType: string | null; createdAt: Date };
  production: { id: string; status: string } | null;
  latestDecision: {
    id: string;
    disposition: string;
    conditions?: unknown;
  } | null;
  decisionApprovals: Array<{
    decisionId: string;
    conditionId: string;
    conditionTextHash: string;
  }>;
  /** Every PO on the same order (for the superseded check). */
  siblings: Array<{ id: string; status: string; productType: string | null; createdAt: Date }>;
}

export function derivePOState(facts: POFacts): POQualityState {
  const { po, production, latestDecision } = facts;
  if (po.status === "cancelled") return "excluded";
  if (po.status === "rejected") {
    const superseded = facts.siblings.some(
      (other) =>
        other.id !== po.id &&
        other.status !== "rejected" &&
        other.status !== "cancelled" &&
        (other.productType ?? null) === (po.productType ?? null) &&
        other.createdAt.getTime() > po.createdAt.getTime(),
    );
    return superseded ? "excluded" : "blocked";
  }
  if (po.status === "draft" || po.status === "pending") return "open";
  if (po.status !== "confirmed") return "open";
  if (!production || production.status === "not_started")
    return "awaiting_production";
  if (
    production.status === "in_progress" ||
    production.status === "sample_production"
  )
    return "in_production";
  if (production.status === "quality_review") {
    if (latestDecision?.disposition === "REWORK_REQUIRED")
      return "rework_required";
    if (latestDecision?.disposition === "REJECTED") return "quality_rejected";
    return "in_quality_review";
  }
  if (production.status === "completed") {
    if (latestDecision?.disposition === "PASSED") return "complete";
    if (
      latestDecision?.disposition === "CONDITIONALLY_ACCEPTED" &&
      unapprovedProductConditions(latestDecision, facts.decisionApprovals)
        .length === 0
    )
      return "complete";
    // A completed run without a permitting decision should be
    // unreachable (the completion gate refuses it); if data ever
    // shows it, the run is treated as still in quality handling,
    // never as complete.
    return "in_quality_review";
  }
  return "in_production";
}

const ORDER_STATUS_BY_PRIORITY: Array<[Exclude<POQualityState, "excluded" | "complete">, string]> = [
  ["quality_rejected", "quality_check"],
  ["rework_required", "quality_check"],
  ["blocked", "quality_check"],
  ["in_production", "in_production"],
  ["awaiting_production", "in_production"],
  ["in_quality_review", "quality_check"],
  ["open", "vendor_confirmed"],
];

/** The order-level aggregate, or null when every PO is excluded
 * (nothing governs — the caller leaves the order untouched). */
export function deriveOrderStatus(poStates: POQualityState[]): string | null {
  const live = poStates.filter((state): state is Exclude<POQualityState, "excluded"> => state !== "excluded");
  if (live.length === 0) return null;
  for (const [state, orderStatus] of ORDER_STATUS_BY_PRIORITY) {
    if (live.includes(state)) return orderStatus;
  }
  return "ready_to_ship";
}

const PRODUCTION_SEGMENT = new Set([
  "vendor_confirmed",
  "in_production",
  "quality_check",
  "ready_to_ship",
]);

/**
 * Load every PO's facts for an order and apply the derivation.
 * Runs inside the caller's transaction; the caller holds the
 * order row lock (the house lock order is order → PO → run).
 * Returns the transition applied, or null when the order is
 * outside the production segment or already at the derived
 * status.
 */
export async function applyOrderFulfilmentDerivation(
  tx: any,
  orderId: string,
): Promise<{ from: string; to: string } | null> {
  const order = await tx.order.findUnique({
    where: { id: orderId },
    select: { id: true, status: true },
  });
  if (!order || !PRODUCTION_SEGMENT.has(order.status)) return null;
  const pos = await tx.purchaseOrder.findMany({
    where: { orderId },
    include: { production: true },
  });
  const siblings = pos.map((po: any) => ({
    id: po.id,
    status: po.status,
    productType: po.productType ?? null,
    createdAt: po.createdAt,
  }));
  const states: POQualityState[] = [];
  for (const po of pos) {
    const production = po.production ?? null;
    let latestDecision: POFacts["latestDecision"] = null;
    let decisionApprovals: POFacts["decisionApprovals"] = [];
    if (production) {
      const decisions = await tx.qualityDecision.findMany({
        where: { productionId: production.id },
        orderBy: { createdAt: "desc" },
      });
      latestDecision = decisions[0] ?? null;
      if (latestDecision) {
        decisionApprovals = await tx.qualityCustomerApproval.findMany({
          where: { decisionId: latestDecision.id },
        });
      }
    }
    states.push(
      derivePOState({
        po: {
          id: po.id,
          status: po.status,
          productType: po.productType ?? null,
          createdAt: po.createdAt,
        },
        production: production
          ? { id: production.id, status: production.status }
          : null,
        latestDecision,
        decisionApprovals,
        siblings,
      }),
    );
  }
  const derived = deriveOrderStatus(states);
  if (!derived || derived === order.status) return null;
  await tx.order.update({
    where: { id: orderId },
    data: { status: derived },
  });
  return { from: order.status, to: derived };
}
