import { beforeAll, afterAll, describe, expect, it } from "vitest";
import Fastify from "fastify";
import { prisma } from "../../lib/prisma";
import { productionRoutes } from "./production.routes";
import { jwtService } from "../auth/services/jwt.service";
import { httpErrorHandler } from "../../utils/http-error-handler";

// Phase E-3c: admin rework management contract. Isolated PG only.

const enabled = process.env.PACKAGEPRO_E3C_ISOLATED_DB === "yes";
let customerId = "";
let vendorId = "";
let vendor2Id = "";
let adminToken = "";
let customerToken = "";

describe.skipIf(!enabled)("E-3c admin rework workflow", () => {
  const app = Fastify();
  const auth = () => ({ authorization: `Bearer ${adminToken}` });
  beforeAll(async () => {
    const u = new URL(process.env.DATABASE_URL || "");
    if (!["localhost", "127.0.0.1"].includes(u.hostname) || !/^\/phasee_[a-z0-9_]+$/.test(u.pathname))
      throw new Error("Isolated phasee DB only");
    const admin = await prisma.user.create({
      data: { email: "e3c-admin@test.invalid", passwordHash: "x", role: "ADMIN" },
    });
    const cust = await prisma.user.create({
      data: { email: "e3c-customer@test.invalid", passwordHash: "x", role: "CUSTOMER", customer: { create: {} } },
      include: { customer: true },
    });
    customerId = cust.customer!.id;
    for (const [email, name] of [["e3c-vendor@test.invalid", "E3C"], ["e3c-vendor2@test.invalid", "E3C2"]] as const) {
      const vend = await prisma.user.create({
        data: {
          email, passwordHash: "x", role: "VENDOR",
          vendor: { create: { companyName: name, address: "a", city: "Cairo", country: "EG", status: "verified" } },
        },
        include: { vendor: true },
      });
      if (!vendorId) vendorId = vend.vendor!.id; else vendor2Id = vend.vendor!.id;
    }
    adminToken = jwtService.generateAccessToken(admin.id, admin.email, "ADMIN");
    customerToken = jwtService.generateAccessToken(cust.id, cust.email, "CUSTOMER");
    app.setErrorHandler(httpErrorHandler as any);
    await app.register(productionRoutes, { prefix: "/api" });
    await app.ready();
  });
  afterAll(async () => { await app.close(); await prisma.$disconnect(); });

  it("QA REWORK_REQUIRED -> admin start/complete/reassign; customer reassign denied; no close route", async () => {
    const order = await prisma.order.create({
      data: {
        customerId, orderNumber: "E3C-1", status: "quality_check" as any,
        subtotal: 100, tax: 0, shippingCost: 0, total: 100, currency: "EGP",
      },
    });
    const po = await prisma.purchaseOrder.create({
      data: {
        orderId: order.id, vendorId, poNumber: "E3C-PO-1",
        status: "confirmed", vendorCost: 50, currency: "EGP", productType: "box",
      },
    });
    const run = await prisma.production.create({
      data: { poId: po.id, vendorId, status: "quality_review" as any, progressPercent: 100, startedAt: new Date() },
    });
    const created = await app.inject({
      method: "POST", url: `/api/production/${run.id}/qa/inspections`, headers: auth(),
      payload: { items: ['dimensional_accuracy','material_quality','print_quality','color_accuracy','finish_quality','packaging'].map((key) => ({ key, result: 'pass' })) },
    });
    const inspectionId = created.json().data.id;
    await app.inject({ method: "POST", url: `/api/production/qa/inspections/${inspectionId}/submit`, headers: auth(), payload: {} });
    const decided = await app.inject({
      method: "POST", url: `/api/production/qa/inspections/${inspectionId}/decision`, headers: auth(),
      payload: {
        disposition: "REWORK_REQUIRED", reason: "Print defects",
        rework: { defectiveQuantity: 10, requiredQuantity: 10 },
      },
    });
    expect(decided.statusCode).toBe(200);
    const list = await app.inject({ method: "GET", url: `/api/production/${run.id}/rework`, headers: auth() });
    expect(list.statusCode).toBe(200);
    const record = list.json().data[0];
    expect(record.status).toBe("REQUESTED");
    expect(record.requiredQuantity).toBe(10);
    const denied = await app.inject({
      method: "POST", url: `/api/production/rework/${record.id}/reassign`,
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { vendorId: vendor2Id, reason: "x" },
    });
    expect([401, 403]).toContain(denied.statusCode);
    const reassigned = await app.inject({
      method: "POST", url: `/api/production/rework/${record.id}/reassign`, headers: auth(),
      payload: { vendorId: vendor2Id, reason: "Capacity" },
    });
    expect(reassigned.statusCode).toBe(200);
    expect(reassigned.json().data.assignedVendorId).toBe(vendor2Id);
    const started = await app.inject({
      method: "POST", url: `/api/production/rework/${record.id}/start`, headers: auth(), payload: {},
    });
    expect(started.statusCode).toBe(200);
    const completed = await app.inject({
      method: "POST", url: `/api/production/rework/${record.id}/complete`, headers: auth(),
      payload: { reworkedQuantity: 10 },
    });
    expect(completed.statusCode).toBe(200);
    expect(completed.json().data.status).toBe("COMPLETED");
    const close = await app.inject({
      method: "POST", url: `/api/production/rework/${record.id}/close`, headers: auth(), payload: {},
    });
    expect(close.statusCode).toBe(404);
  });
});
