import { beforeAll, afterAll, describe, expect, it } from "vitest";
import Fastify from "fastify";
import { prisma } from "../../lib/prisma";
import { productionRoutes } from "./production.routes";
import { jwtService } from "../auth/services/jwt.service";
import { httpErrorHandler } from "../../utils/http-error-handler";

// Phase E-3a: admin read-only production projection. Isolated
// PostgreSQL only; inert unless PACKAGEPRO_E3A_ISOLATED_DB=yes and
// DATABASE_URL names a local phasee_* database.

const enabled = process.env.PACKAGEPRO_E3A_ISOLATED_DB === "yes";
let seq = 0;
let customerId = "";
let vendorId = "";
let adminToken = "";
let customerToken = "";

async function makeOrder(poCount: number, withRun: boolean) {
  seq += 1;
  const order = await prisma.order.create({
    data: {
      customerId, orderNumber: `E3A-${seq}`, status: "in_production" as any,
      subtotal: 100, tax: 0, shippingCost: 0, total: 100, currency: "EGP",
    },
  });
  const pos: any[] = [];
  for (let i = 0; i < poCount; i++) {
    const po = await prisma.purchaseOrder.create({
      data: {
        orderId: order.id, vendorId, poNumber: `E3A-PO-${seq}-${i}`,
        status: "confirmed", vendorCost: 50, currency: "EGP", productType: i === 0 ? "box" : "bag",
      },
    });
    if (withRun) {
      const run = await prisma.production.create({
        data: { poId: po.id, vendorId, status: "in_progress" as any, progressPercent: 40, startedAt: new Date() },
      });
      const s1 = await prisma.sample.create({ data: { productionId: run.id, photoUrls: [], status: "rejected" as any } });
      const s2 = await prisma.sample.create({ data: { productionId: run.id, photoUrls: [], status: "approved" as any } });
      await prisma.sample.update({ where: { id: s1.id }, data: { supersededById: s2.id } });
    }
    pos.push(po);
  }
  return { order, pos };
}

describe.skipIf(!enabled)("E-3a admin production projection", () => {
  const app = Fastify();
  beforeAll(async () => {
    const u = new URL(process.env.DATABASE_URL || "");
    if (!["localhost", "127.0.0.1"].includes(u.hostname) || !/^\/phasee_[a-z0-9_]+$/.test(u.pathname))
      throw new Error("Isolated phasee DB only");
    const admin = await prisma.user.create({
      data: { email: "e3a-admin@test.invalid", passwordHash: "x", role: "ADMIN" },
    });
    const cust = await prisma.user.create({
      data: { email: "e3a-customer@test.invalid", passwordHash: "x", role: "CUSTOMER", customer: { create: {} } },
      include: { customer: true },
    });
    customerId = cust.customer!.id;
    const vend = await prisma.user.create({
      data: {
        email: "e3a-vendor@test.invalid", passwordHash: "x", role: "VENDOR",
        vendor: { create: { companyName: "E3A", address: "a", city: "Cairo", country: "EG", status: "verified" } },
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

  it("admin succeeds, multi-PO distinct, no cost/notification internals, no writes", async () => {
    const { order } = await makeOrder(2, true);
    const before = await prisma.auditLog.count();
    const res = await app.inject({
      method: "GET", url: `/api/admin/orders/${order.id}/production`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.data.purchaseOrders).toHaveLength(2);
    expect(body.data.purchaseOrders[0].production.samples).toHaveLength(2);
    expect(body.data.purchaseOrders[0].production.samples[0].supersededById).toBeTruthy();
    const text = res.payload;
    for (const banned of ["vendorCost", "margin", "NotificationState", "deliveredNotification", "createdNotification"])
      expect(text).not.toContain(banned);
    expect(await prisma.auditLog.count()).toBe(before);
  });

  it("PO without run renders production null; unknown order 404", async () => {
    const { order } = await makeOrder(1, false);
    const res = await app.inject({
      method: "GET", url: `/api/admin/orders/${order.id}/production`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.purchaseOrders[0].production).toBeNull();
    const missing = await app.inject({
      method: "GET", url: `/api/admin/orders/nope/production`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(missing.statusCode).toBe(404);
  });

  it("non-admin and unauthenticated rejected", async () => {
    const { order } = await makeOrder(1, false);
    const cust = await app.inject({
      method: "GET", url: `/api/admin/orders/${order.id}/production`,
      headers: { authorization: `Bearer ${customerToken}` },
    });
    expect([401, 403]).toContain(cust.statusCode);
    const anon = await app.inject({ method: "GET", url: `/api/admin/orders/${order.id}/production` });
    expect([401, 403]).toContain(anon.statusCode);
  });

  it("R1: progress history per run, ordered, not mixed across POs", async () => {
    const { order, pos } = await makeOrder(2, true);
    const runs = await prisma.production.findMany({ where: { poId: { in: pos.map((x: any) => x.id) } }, orderBy: { createdAt: "asc" } });
    const actor = await prisma.user.findFirst({ where: { email: "e3a-admin@test.invalid" } });
    for (const [from, to] of [[0, 20], [20, 40]] as const) {
      await prisma.auditLog.create({
        data: {
          userId: actor!.id, action: "PRODUCTION_PROGRESS_UPDATED" as any,
          resource: `production:${runs[0].id}`, success: true,
          details: { productionId: runs[0].id, poId: pos[0].id, fromPercent: from, toPercent: to },
        },
      });
    }
    const res = await app.inject({
      method: "GET", url: `/api/admin/orders/${order.id}/production`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(res.statusCode).toBe(200);
    const posOut = res.json().data.purchaseOrders;
    const withHist = posOut.find((x: any) => x.production.id === runs[0].id);
    const without = posOut.find((x: any) => x.production.id === runs[1].id);
    expect(withHist.production.progressHistory.map((e: any) => e.toPercent)).toEqual([20, 40]);
    expect(without.production.progressHistory).toEqual([]);
    expect(res.payload).not.toContain("vendorCost");
  });
});
