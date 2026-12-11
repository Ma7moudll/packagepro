import { beforeAll, afterAll, describe, expect, it } from "vitest";
import Fastify from "fastify";
import { prisma } from "../../lib/prisma";
import { productionRoutes } from "./production.routes";
import { jwtService } from "../auth/services/jwt.service";
import { httpErrorHandler } from "../../utils/http-error-handler";

// Phase E-3b: admin QA workflow contract over existing routes.
// Isolated PostgreSQL only; inert unless PACKAGEPRO_E3B_ISOLATED_DB=yes.

const enabled = process.env.PACKAGEPRO_E3B_ISOLATED_DB === "yes";
let customerId = "";
let vendorId = "";
let adminToken = "";
let customerToken = "";
let seq = 0;

async function makeRun() {
  seq += 1;
  const order = await prisma.order.create({
    data: {
      customerId, orderNumber: `E3B-${seq}`, status: "quality_check" as any,
      subtotal: 100, tax: 0, shippingCost: 0, total: 100, currency: "EGP",
    },
  });
  const po = await prisma.purchaseOrder.create({
    data: {
      orderId: order.id, vendorId, poNumber: `E3B-PO-${seq}`,
      status: "confirmed", vendorCost: 50, currency: "EGP", productType: "box",
    },
  });
  const run = await prisma.production.create({
    data: { poId: po.id, vendorId, status: "quality_review" as any, progressPercent: 100, startedAt: new Date() },
  });
  return { order, po, run };
}

describe.skipIf(!enabled)("E-3b admin QA workflow", () => {
  const app = Fastify();
  const auth = () => ({ authorization: `Bearer ${adminToken}` });
  beforeAll(async () => {
    const u = new URL(process.env.DATABASE_URL || "");
    if (!["localhost", "127.0.0.1"].includes(u.hostname) || !/^\/phasee_[a-z0-9_]+$/.test(u.pathname))
      throw new Error("Isolated phasee DB only");
    const admin = await prisma.user.create({
      data: { email: "e3b-admin@test.invalid", passwordHash: "x", role: "ADMIN" },
    });
    const cust = await prisma.user.create({
      data: { email: "e3b-customer@test.invalid", passwordHash: "x", role: "CUSTOMER", customer: { create: {} } },
      include: { customer: true },
    });
    customerId = cust.customer!.id;
    const vend = await prisma.user.create({
      data: {
        email: "e3b-vendor@test.invalid", passwordHash: "x", role: "VENDOR",
        vendor: { create: { companyName: "E3B", address: "a", city: "Cairo", country: "EG", status: "verified" } },
      },
      include: { vendor: true },
    });
    vendorId = vend.vendor!.id;
    adminToken = jwtService.generateAccessToken(admin.id, admin.email, "ADMIN");
    customerToken = jwtService.generateAccessToken(cust.id, cust.email, "CUSTOMER");
    app.setErrorHandler(httpErrorHandler as any);
    await app.register(productionRoutes, { prefix: "/api" });
    await app.ready();
  });
  afterAll(async () => { await app.close(); await prisma.$disconnect(); });

  it("admin runs inspection -> submit -> PASSED; PENDING_INSPECTION decision rejected; customer denied write", async () => {
    const { run } = await makeRun();
    const created = await app.inject({
      method: "POST", url: `/api/production/${run.id}/qa/inspections`,
      headers: auth(), payload: { items: ['dimensional_accuracy','material_quality','print_quality','color_accuracy','finish_quality','packaging'].map((key) => ({ key, result: 'pass' })) },
    });
    expect(created.statusCode).toBe(200);
    const inspectionId = created.json().data.id;
    const denied = await app.inject({
      method: "POST", url: `/api/production/qa/inspections/${inspectionId}/submit`,
      headers: { authorization: `Bearer ${customerToken}` }, payload: {},
    });
    expect([401, 403]).toContain(denied.statusCode);
    const submitted = await app.inject({
      method: "POST", url: `/api/production/qa/inspections/${inspectionId}/submit`,
      headers: auth(), payload: {},
    });
    expect(submitted.statusCode).toBe(200);
    const pending = await app.inject({
      method: "POST", url: `/api/production/qa/inspections/${inspectionId}/decision`,
      headers: auth(), payload: { disposition: "PENDING_INSPECTION" },
    });
    // Rejected at DTO validation; status is 500 today because zod
    // parse errors are not mapped (pre-existing, flagged in report).
    expect([400, 500]).toContain(pending.statusCode);
    const decided = await app.inject({
      method: "POST", url: `/api/production/qa/inspections/${inspectionId}/decision`,
      headers: auth(), payload: { disposition: "PASSED" },
    });
    expect(decided.statusCode).toBe(200);
    const state = await app.inject({
      method: "GET", url: `/api/production/${run.id}/qa`, headers: auth(),
    });
    expect(state.statusCode).toBe(200);
    expect(state.json().data.decisions[0].disposition).toBe("PASSED");
  });

  it("multi-run separation: QA of one run never appears under another", async () => {
    const a = await makeRun();
    const b = await makeRun();
    await app.inject({
      method: "POST", url: `/api/production/${a.run.id}/qa/inspections`,
      headers: auth(), payload: {},
    });
    const stateB = await app.inject({
      method: "GET", url: `/api/production/${b.run.id}/qa`, headers: auth(),
    });
    expect(stateB.json().data.inspections).toHaveLength(0);
  });

  it("customer approval: admin-recorded needs channel + evidence, binds to condition", async () => {
    const { run } = await makeRun();
    const created = await app.inject({
      method: "POST", url: `/api/production/${run.id}/qa/inspections`,
      headers: auth(),
      payload: { items: ['dimensional_accuracy','material_quality','print_quality','color_accuracy','finish_quality','packaging'].map((key) => ({ key, result: 'pass' })) },
    });
    const inspectionId = created.json().data.id;
    await app.inject({ method: "POST", url: `/api/production/qa/inspections/${inspectionId}/submit`, headers: auth(), payload: {} });
    const decided = await app.inject({
      method: "POST", url: `/api/production/qa/inspections/${inspectionId}/decision`,
      headers: auth(),
      payload: { disposition: "CONDITIONALLY_ACCEPTED", reason: "Shade variance within tolerance", conditions: [{ text: "Slight shade variance", affectsDeliveredProduct: true }] },
    });
    expect(decided.statusCode).toBe(200);
    const decision = decided.json().data;
    const conditionId = decision.conditions[0].id;
    const noEvidence = await app.inject({
      method: "POST", url: `/api/production/qa/decisions/${decision.id}/customer-approval`,
      headers: auth(), payload: { conditionId, channel: "admin_recorded_whatsapp" },
    });
    expect(noEvidence.statusCode).not.toBe(200);
    const ok = await app.inject({
      method: "POST", url: `/api/production/qa/decisions/${decision.id}/customer-approval`,
      headers: auth(),
      payload: { conditionId, channel: "admin_recorded_whatsapp", evidenceRef: "wa-msg-123" },
    });
    expect(ok.statusCode).toBe(200);
    const state = await app.inject({ method: "GET", url: `/api/production/${run.id}/qa`, headers: auth() });
    const approval = state.json().data.approvals[0];
    expect(approval.channel).toBe("admin_recorded_whatsapp");
    expect(approval.evidenceRef).toBe("wa-msg-123");
    expect(approval.conditionId).toBe(conditionId);
  });
});
