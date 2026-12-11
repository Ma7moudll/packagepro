import { beforeAll, afterAll, describe, expect, it } from "vitest";
import Fastify from "fastify";
import { prisma } from "../../lib/prisma";
import { poService } from "./po.service";
import { poRoutes } from "./po.routes";
import { productionService } from "../production/production.service";
import { orderService } from "../orders/order.service";
import { shipmentService } from "../shipments/shipment.service";
import { qaService } from "../production/qa.service";
import { approvalContentHash } from "../orders/approval-snapshot";
import { jwtService } from "../auth/services/jwt.service";
import { httpErrorHandler } from "../../utils/http-error-handler";

// Phase C / F3 — production-aware PO cancellation guard (DEC-4,
// approved by Mahmoud 2026-12-11): ordinary cancellation is
// allowed before production starts under the current PO states,
// and forbidden once production has started, while QA/Rework is
// open, or after shipment/delivery. Real services against an
// isolated PostgreSQL database only; the suite is inert unless
// PACKAGEPRO_PO_CANCEL_ISOLATED_DB=yes and DATABASE_URL names a
// local phasec_* database. All rows are synthetic fixtures.

const enabled = process.env.PACKAGEPRO_PO_CANCEL_ISOLATED_DB === "yes";
const admin = { userId: "f3-admin", role: "ADMIN" as const };
let seq = 0;
let customerId = "";
let vendorId = "";

async function makePO(opts: {
  poStatus?: string;
  orderStatus?: string;
  productionStatus?: string | null;
  inspectionStatus?: "DRAFT" | "SUBMITTED" | null;
  disposition?: string | null;
  reworkStatus?: string | null;
  shipmentStatus?: string | null;
  startable?: boolean;
} = {}) {
  seq += 1;
  const order = await prisma.order.create({
    data: {
      customerId,
      orderNumber: `F3-${seq}`,
      status: (opts.orderStatus ?? "vendor_confirmed") as any,
      subtotal: 100, tax: 0, shippingCost: 0, total: 100, currency: "EGP",
    },
  });
  const po = await prisma.purchaseOrder.create({
    data: {
      orderId: order.id, vendorId, poNumber: `F3-PO-${seq}`,
      status: opts.poStatus ?? "confirmed", vendorCost: 50, currency: "EGP",
      productType: "box",
      ...(opts.startable ? { printFileUrl: "" } : {}),
    },
  });
  let production: any = null;
  if (opts.productionStatus) {
    production = await prisma.production.create({
      data: {
        poId: po.id, vendorId, status: opts.productionStatus as any,
        startedAt: opts.productionStatus === "not_started" ? null : new Date(),
        completedAt: opts.productionStatus === "completed" ? new Date() : null,
      },
    });
  }
  let inspection: any = null;
  let decision: any = null;
  if (opts.inspectionStatus && production) {
    inspection = await prisma.qualityInspection.create({
      data: {
        productionId: production.id, poId: po.id, orderId: order.id,
        inspectorId: admin.userId, status: opts.inspectionStatus,
        checklistVersion: "v1", checklistDefinition: {}, items: [],
        submittedAt: opts.inspectionStatus === "SUBMITTED" ? new Date() : null,
      },
    });
    if (opts.disposition) {
      decision = await prisma.qualityDecision.create({
        data: {
          inspectionId: inspection.id, productionId: production.id,
          poId: po.id, orderId: order.id,
          disposition: opts.disposition as any,
          decidedById: admin.userId, decidedByRole: "ADMIN",
        },
      });
    }
  }
  let rework: any = null;
  if (opts.reworkStatus && production) {
    if (!decision) throw new Error("fixture: rework needs a decision");
    rework = await prisma.reworkRecord.create({
      data: {
        decisionId: decision.id, productionId: production.id,
        poId: po.id, orderId: order.id, reason: "fixture",
        decidedAt: new Date(), status: opts.reworkStatus as any,
        assignedVendorId: vendorId,
      },
    });
  }
  if (opts.shipmentStatus) {
    await prisma.shipment.create({
      data: { orderId: order.id, status: opts.shipmentStatus as any },
    });
  }
  if (opts.startable) {
    const design = await prisma.design.create({
      data: { orderId: order.id, name: "f3", designData: { a: 1 }, status: "approved" },
    });
    await prisma.approvalRequest.create({
      data: {
        orderId: order.id, designId: design.id, status: "approved",
        contentHash: approvalContentHash(design as any),
        designSnapshot: {}, printFileId: "f", printSha256: "",
        printSnapshotUrl: "", expiresAt: new Date(Date.now() + 86400000),
        approvedAt: new Date(),
      },
    });
  }
  return { order, po, production, inspection, decision, rework };
}

async function expectBlocked(poId: string) {
  const before = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: poId } });
  const err: any = await poService.cancelPO(poId, admin, "f3 test").then(
    () => null, (e) => e,
  );
  expect(err, "cancellation must be refused").not.toBeNull();
  expect(err.statusCode).toBe(409);
  expect(err.reason).toBe("PO_CANCELLATION_BLOCKED");
  const after = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: poId } });
  expect(after.status).toBe(before.status);
  expect(after.cancelledAt).toBeNull();
  expect(after.cancellationReason).toBeNull();
  const audits = await prisma.auditLog.count({
    where: { resource: `purchase-order:${poId}`, action: "PO_CANCELLED" as any },
  });
  expect(audits).toBe(0);
  return err;
}

describe.skipIf(!enabled)("F3 production-aware PO cancellation guard", () => {
  beforeAll(async () => {
    const u = new URL(process.env.DATABASE_URL || "");
    if (!["localhost", "127.0.0.1"].includes(u.hostname) || !/^\/phasec_[a-z0-9_]+$/.test(u.pathname))
      throw new Error("Isolated phasec DB only");
    await prisma.user.create({
      data: { id: admin.userId, email: "f3-admin@test.invalid", passwordHash: "x", role: "ADMIN" },
    });
    const cust = await prisma.user.create({
      data: {
        email: "f3-customer@test.invalid", passwordHash: "x", role: "CUSTOMER",
        customer: { create: {} },
      },
      include: { customer: true },
    });
    customerId = cust.customer!.id;
    const vend = await prisma.user.create({
      data: {
        email: "f3-vendor@test.invalid", passwordHash: "x", role: "VENDOR",
        vendor: { create: { companyName: "F3", address: "a", city: "Cairo", country: "EG", status: "verified" } },
      },
      include: { vendor: true },
    });
    vendorId = vend.vendor!.id;
  });
  afterAll(async () => { await prisma.$disconnect(); });

  it("1. cancels before production (draft/pending/confirmed, no run)", async () => {
    for (const poStatus of ["draft", "pending", "confirmed"]) {
      const { po } = await makePO({ poStatus, orderStatus: "ready_for_routing" });
      const out = await poService.cancelPO(po.id, admin, "changed mind");
      expect(out.status).toBe("cancelled");
      expect(out.cancellationReason).toBe("changed mind");
      const audits = await prisma.auditLog.count({
        where: { resource: `purchase-order:${po.id}`, action: "PO_CANCELLED" as any },
      });
      expect(audits).toBe(1);
    }
  });

  it("2/8/9/10. refuses with an active ProductionRun, nothing changes", async () => {
    const { po, production } = await makePO({ productionStatus: "in_progress", orderStatus: "in_production" });
    await expectBlocked(po.id);
    const run = await prisma.production.findUniqueOrThrow({ where: { id: production.id } });
    expect(run.status).toBe("in_progress");
  });

  it("3. refuses with a pending (not_started) ProductionRun", async () => {
    const { po } = await makePO({ productionStatus: "not_started" });
    await expectBlocked(po.id);
  });

  it("4. refuses with open (DRAFT) QA", async () => {
    const { po } = await makePO({
      productionStatus: "quality_review", orderStatus: "quality_check",
      inspectionStatus: "DRAFT",
    });
    await expectBlocked(po.id);
  });

  it("5. refuses with submitted QA awaiting decision", async () => {
    const { po } = await makePO({
      productionStatus: "quality_review", orderStatus: "quality_check",
      inspectionStatus: "SUBMITTED",
    });
    await expectBlocked(po.id);
  });

  it("6. refuses with open (REQUESTED) rework", async () => {
    const { po } = await makePO({
      productionStatus: "quality_review", orderStatus: "quality_check",
      inspectionStatus: "SUBMITTED", disposition: "REWORK_REQUIRED",
      reworkStatus: "REQUESTED",
    });
    await expectBlocked(po.id);
  });

  it("7. refuses with active (IN_PROGRESS) rework", async () => {
    const { po } = await makePO({
      productionStatus: "quality_review", orderStatus: "quality_check",
      inspectionStatus: "SUBMITTED", disposition: "REWORK_REQUIRED",
      reworkStatus: "IN_PROGRESS",
    });
    await expectBlocked(po.id);
  });

  it("11-17. advanced states all refuse ordinary cancellation (DEC-4)", async () => {
    const cases: Array<[string, Parameters<typeof makePO>[0]]> = [
      ["production completed", { productionStatus: "completed", orderStatus: "quality_check" }],
      ["QA passed", { productionStatus: "quality_review", orderStatus: "quality_check", inspectionStatus: "SUBMITTED", disposition: "PASSED" }],
      ["QA rejected", { productionStatus: "quality_review", orderStatus: "quality_check", inspectionStatus: "SUBMITTED", disposition: "REJECTED" }],
      ["rework completed awaiting re-inspection", { productionStatus: "quality_review", orderStatus: "quality_check", inspectionStatus: "SUBMITTED", disposition: "REWORK_REQUIRED", reworkStatus: "COMPLETED" }],
      ["rework closed accepted", { productionStatus: "completed", orderStatus: "ready_to_ship", inspectionStatus: "SUBMITTED", disposition: "REWORK_REQUIRED", reworkStatus: "CLOSED_ACCEPTED" }],
      ["ready to ship", { productionStatus: "completed", orderStatus: "ready_to_ship" }],
      ["shipped", { productionStatus: "completed", orderStatus: "shipped", shipmentStatus: "in_transit" }],
      ["delivered", { productionStatus: "completed", orderStatus: "delivered", shipmentStatus: "delivered" }],
    ];
    for (const [, opts] of cases) {
      const { po } = await makePO(opts);
      await expectBlocked(po.id);
    }
  });

  it("shipment alone (no run row) still blocks after pickup", async () => {
    const { po } = await makePO({ orderStatus: "shipped", shipmentStatus: "picked_up" });
    await expectBlocked(po.id);
  });

  it("18/22. cancel vs production start: exactly one wins", async () => {
    for (let i = 0; i < 5; i++) {
      const { po } = await makePO({ startable: true });
      const [cancel, start] = await Promise.allSettled([
        poService.cancelPO(po.id, admin, "race"),
        productionService.startProduction(po.id, admin),
      ]);
      const wins = [cancel, start].filter((r) => r.status === "fulfilled").length;
      expect(wins).toBe(1);
      const after = await prisma.purchaseOrder.findUniqueOrThrow({
        where: { id: po.id }, include: { production: true },
      });
      if (after.status === "cancelled") {
        expect(after.production).toBeNull();
      } else {
        expect(after.status).toBe("confirmed");
        expect(after.production?.status).toBe("in_progress");
      }
    }
  });

  it("19/22. cancel vs QA start: QA lands, cancellation refused", async () => {
    const { po, production } = await makePO({ productionStatus: "in_progress", orderStatus: "in_production" });
    const [cancel, qa] = await Promise.allSettled([
      poService.cancelPO(po.id, admin, "race"),
      qaService.createInspection(production.id, {}, admin),
    ]);
    expect(qa.status).toBe("fulfilled");
    expect(cancel.status).toBe("rejected");
    if (cancel.status === "rejected") expect((cancel.reason as any).reason).toBe("PO_CANCELLATION_BLOCKED");
    const after = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } });
    expect(after.status).toBe("confirmed");
  });

  it("20/22. cancel vs rework creation: rework lands, cancellation refused", async () => {
    const { po, inspection } = await makePO({
      productionStatus: "quality_review", orderStatus: "quality_check",
      inspectionStatus: "SUBMITTED",
    });
    const [cancel, decision] = await Promise.allSettled([
      poService.cancelPO(po.id, admin, "race"),
      qaService.recordDecision(inspection.id, { disposition: "REWORK_REQUIRED", reason: "defect found", rework: { requiredQuantity: 1 } }, admin),
    ]);
    expect(decision.status).toBe("fulfilled");
    expect(cancel.status).toBe("rejected");
    if (cancel.status === "rejected") expect((cancel.reason as any).reason).toBe("PO_CANCELLATION_BLOCKED");
    const rework = await prisma.reworkRecord.findFirst({ where: { poId: po.id } });
    expect(rework?.status).toBe("REQUESTED");
    const after = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } });
    expect(after.status).toBe("confirmed");
  });

  it("21. two concurrent cancels: one wins, one audit row", async () => {
    const { po } = await makePO({ orderStatus: "ready_for_routing" });
    const results = await Promise.allSettled([
      poService.cancelPO(po.id, admin, "first"),
      poService.cancelPO(po.id, admin, "second"),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const loser = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect((loser.reason as any).statusCode).toBe(409);
    const audits = await prisma.auditLog.count({
      where: { resource: `purchase-order:${po.id}`, action: "PO_CANCELLED" as any },
    });
    expect(audits).toBe(1);
  });

  it("23-25. failure inside the transaction rolls back fully, no audit", async () => {
    const { po } = await makePO({ orderStatus: "ready_for_routing" });
    // A nonexistent actor id makes the in-transaction audit insert
    // fail on its user FK AFTER the PO update — the whole
    // cancellation must roll back.
    const err: any = await poService
      .cancelPO(po.id, { userId: "f3-no-such-user", role: "ADMIN" as const }, "boom")
      .then(() => null, (e) => e);
    expect(err).not.toBeNull();
    const after = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } });
    expect(after.status).toBe("confirmed");
    expect(after.cancelledAt).toBeNull();
    const audits = await prisma.auditLog.count({
      where: { resource: `purchase-order:${po.id}` },
    });
    expect(audits).toBe(0);
  });

  // Phase C / F3 shipping-race closure: the administrative walk to
  // shipped/delivered and createShipment must serialise against
  // cancelPO on the order row lock. Invariant: no committed state
  // with a cancelled PO and a shipped/delivered order (when no live
  // PO remains).
  it("shipping race: cancel first, administrative shipped walk refused", async () => {
    const { order, po } = await makePO({ orderStatus: "ready_to_ship" });
    await poService.cancelPO(po.id, admin, "cancel first");
    const err: any = await orderService
      .updateOrderStatus(order.id, "shipped" as any, admin.userId)
      .then(() => null, (e) => e);
    expect(err).not.toBeNull();
    expect(err.statusCode).toBe(409);
    const after = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(after.status).toBe("ready_to_ship");
    expect(after.shippedAt).toBeNull();
  });

  it("shipping race: shipped first, cancellation refused PO_CANCELLATION_BLOCKED", async () => {
    const { order, po } = await makePO({ orderStatus: "ready_to_ship" });
    await orderService.updateOrderStatus(order.id, "shipped" as any, admin.userId);
    await expectBlocked(po.id);
  });

  it("shipping race: concurrent cancel vs administrative shipped — invariant holds", async () => {
    const { order, po } = await makePO({ orderStatus: "ready_to_ship" });
    const results = await Promise.allSettled([
      poService.cancelPO(po.id, admin, "race"),
      orderService.updateOrderStatus(order.id, "shipped" as any, admin.userId),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const finalPo = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } });
    const finalOrder = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(
      finalPo.status === "cancelled" && ["shipped", "delivered"].includes(finalOrder.status),
    ).toBe(false);
  });

  it("shipping race: createShipment after cancellation refused, no label reserved", async () => {
    const { order, po } = await makePO({ orderStatus: "ready_to_ship" });
    await poService.cancelPO(po.id, admin, "cancel before shipment");
    const err: any = await shipmentService
      .createShipment(order.id, admin)
      .then(() => null, (e) => e);
    expect(err).not.toBeNull();
    expect(err.statusCode).toBe(409);
    expect(await prisma.shipment.findUnique({ where: { orderId: order.id } })).toBeNull();
    const after = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(after.status).toBe("ready_to_ship");
  });

  it("shipping control: cancelled PO beside a live replacement PO still ships", async () => {
    const { order, po } = await makePO({ orderStatus: "ready_to_ship" });
    await poService.cancelPO(po.id, admin, "reassigned");
    seq += 1;
    await prisma.purchaseOrder.create({
      data: {
        orderId: order.id, vendorId, poNumber: `F3-PO-${seq}`,
        status: "confirmed", vendorCost: 50, currency: "EGP", productType: "box",
      },
    });
    const updated = await orderService.updateOrderStatus(order.id, "shipped" as any, admin.userId);
    expect(updated.status).toBe("shipped");
  });

  it("HTTP: cancel endpoint refuses post-production with the reason", async () => {
    const app = Fastify();
    app.setErrorHandler(httpErrorHandler as any);
    await app.register(poRoutes, { prefix: "/api" });
    await app.ready();
    try {
      const { po } = await makePO({ productionStatus: "in_progress", orderStatus: "in_production" });
      const token = jwtService.generateAccessToken(admin.userId, "f3-admin@test.invalid", "ADMIN");
      const res = await app.inject({
        method: "POST", url: `/api/purchase-orders/${po.id}/cancel`,
        headers: { authorization: `Bearer ${token}` },
        payload: { reason: "http test" },
      });
      expect(res.statusCode).toBe(409);
      const body = res.json();
      expect(body.reason).toBe("PO_CANCELLATION_BLOCKED");
      const ok = await makePO({ orderStatus: "ready_for_routing" });
      const res2 = await app.inject({
        method: "POST", url: `/api/purchase-orders/${ok.po.id}/cancel`,
        headers: { authorization: `Bearer ${token}` },
        payload: { reason: "http ok" },
      });
      expect(res2.statusCode).toBe(200);
      expect(res2.json().data.status).toBe("cancelled");
    } finally {
      await app.close();
    }
  });
});
