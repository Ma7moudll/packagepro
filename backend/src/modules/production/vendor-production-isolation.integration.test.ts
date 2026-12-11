import { beforeAll, afterAll, describe, expect, it } from "vitest";
import Fastify from "fastify";
import { prisma } from "../../lib/prisma";
import { productionRoutes } from "./production.routes";
import { vendorRoutes } from "../vendors/vendor.routes";
import { poRoutes } from "../purchase-orders/po.routes";
import { jwtService } from "../auth/services/jwt.service";
import { httpErrorHandler } from "../../utils/http-error-handler";

// Phase E-3e: vendor isolation contract. Isolated PG only.

const enabled = process.env.PACKAGEPRO_E3E_ISOLATED_DB === "yes";
let customerId = "";
let vendorA = "";
let vendorB = "";
let tokenA = "";
let tokenB = "";

describe.skipIf(!enabled)("E-3e vendor isolation", () => {
  const app = Fastify();
  beforeAll(async () => {
    const u = new URL(process.env.DATABASE_URL || "");
    if (!["localhost", "127.0.0.1"].includes(u.hostname) || !/^\/phasee_[a-z0-9_]+$/.test(u.pathname))
      throw new Error("Isolated phasee DB only");
    const cust = await prisma.user.create({
      data: { email: "e3e-customer@test.invalid", passwordHash: "x", role: "CUSTOMER", customer: { create: {} } },
      include: { customer: true },
    });
    customerId = cust.customer!.id;
    for (const [email, name] of [["e3e-a@test.invalid", "A"], ["e3e-b@test.invalid", "B"]] as const) {
      const vend = await prisma.user.create({
        data: {
          email, passwordHash: "x", role: "VENDOR",
          vendor: { create: { companyName: name, address: "a", city: "Cairo", country: "EG", status: "verified" } },
        },
        include: { vendor: true },
      });
      if (!vendorA) { vendorA = vend.vendor!.id; tokenA = jwtService.generateAccessToken(vend.id, vend.email, "VENDOR"); }
      else { vendorB = vend.vendor!.id; tokenB = jwtService.generateAccessToken(vend.id, vend.email, "VENDOR"); }
    }
    app.setErrorHandler(httpErrorHandler as any);
    await app.register(productionRoutes, { prefix: "/api" });
    await app.register(vendorRoutes, { prefix: "/api" });
    await app.register(poRoutes, { prefix: "/api" });
    await app.ready();
  });
  afterAll(async () => { await app.close(); await prisma.$disconnect(); });

  it("vendor B cannot read vendor A QA; approval projection hides evidence/channel", async () => {
    const order = await prisma.order.create({
      data: {
        customerId, orderNumber: "E3E-1", status: "quality_check" as any,
        subtotal: 100, tax: 0, shippingCost: 0, total: 100, currency: "EGP",
      },
    });
    const po = await prisma.purchaseOrder.create({
      data: {
        orderId: order.id, vendorId: vendorA, poNumber: "E3E-PO-1",
        status: "confirmed", vendorCost: 50, currency: "EGP", productType: "box",
      },
    });
    const run = await prisma.production.create({
      data: { poId: po.id, vendorId: vendorA, status: "quality_review" as any, progressPercent: 100, startedAt: new Date() },
    });
    const denied = await app.inject({
      method: "GET", url: `/api/production/${run.id}/qa`,
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect([401, 403]).toContain(denied.statusCode);
    const own = await app.inject({
      method: "GET", url: `/api/production/${run.id}/qa`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(own.statusCode).toBe(200);
    expect(own.payload).not.toContain("evidenceRef");
    expect(own.payload).not.toContain("admin_recorded");
    expect(own.payload).not.toContain("vendorCost");
    const ordersB = await app.inject({
      method: "GET", url: `/api/vendors/orders`,
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(ordersB.statusCode).toBe(200);
    expect(ordersB.payload).not.toContain("E3E-PO-1");
    const direct = await app.inject({
      method: "GET", url: `/api/purchase-orders/${po.id}`,
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect([401, 403, 404]).toContain(direct.statusCode);
    expect(direct.payload).not.toContain("vendorCost");
  });
});
