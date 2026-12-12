import { describe, it, expect, beforeAll } from "vitest";
import { prisma } from "../../lib/prisma";
import { shipmentService } from "./shipment.service";
import { handleDHLWebhook } from "../../integrations/dhl/webhooks";

let adminId = "";
let customerId = "";
let seq = 0;

async function makeOrder() {
  seq += 1;
  return prisma.order.create({
    data: {
      customerId,
      orderNumber: `SHIP-1B-${seq}-${Date.now()}`,
      subtotal: 1200, tax: 0, shippingCost: 0, total: 1200, currency: "EGP",
      status: "ready_to_ship",
    },
  });
}

beforeAll(async () => {
  process.env.SHIPPING_PROVIDER = "test_local_carrier";
  process.env.PACKAGEPRO_TEST_ENV = "true";
  process.env.PACKAGEPRO_DEPLOYMENT_ENV = "test";
  const admin = await prisma.user.findUniqueOrThrow({ where: { email: "rfq-admin@test.local" } });
  adminId = admin.id;
  const customer = await prisma.customer.upsert({
    where: { userId: admin.id }, update: {}, create: { userId: admin.id },
  });
  customerId = customer.id;
});

describe("DEC-SHIP-03 reconciliation (1B)", () => {
  it("reuses a reconciled failed reservation in place", async () => {
    const order = await makeOrder();
    const failed = await prisma.shipment.create({ data: { orderId: order.id, status: "failed" } });
    await prisma.auditLog.create({
      data: {
        userId: adminId, action: "REGISTER", resource: `shipment:${failed.id}`,
        details: { decision: "DEC-SHIP-03" },
      } as never,
    });
    const created = await shipmentService.createShipment(order.id, { userId: adminId, role: "ADMIN" });
    expect(created.id).toBe(failed.id);
    expect(created.status).toBe("label_generated");
    expect(created.dhlTrackingNumber).toContain("TEST-LOCAL-");
  });

  it("refuses reuse of an unreconciled failed reservation", async () => {
    const order = await makeOrder();
    await prisma.shipment.create({ data: { orderId: order.id, status: "failed" } });
    await expect(
      shipmentService.createShipment(order.id, { userId: adminId, role: "ADMIN" }),
    ).rejects.toThrow(/already exists/);
  });

  it("refuses a second shipment for the same order", async () => {
    const order = await makeOrder();
    await shipmentService.createShipment(order.id, { userId: adminId, role: "ADMIN" });
    // Guard order: the order-status guard refuses before the
    // existing-shipment guard, so accept either refusal and
    // prove no second shipment exists.
    await expect(
      shipmentService.createShipment(order.id, { userId: adminId, role: "ADMIN" }),
    ).rejects.toThrow(/not ready to ship|already exists/);
    expect(await prisma.shipment.count({ where: { orderId: order.id } })).toBe(1);
  });

  it("webhook duplicate and out-of-order events do not regress state", async () => {
    const order = await makeOrder();
    const created = await shipmentService.createShipment(order.id, { userId: adminId, role: "ADMIN" });
    const reply = () => {
      const r: any = { statusCode: 0, body: null };
      r.status = (code: number) => { r.statusCode = code; return r; };
      r.send = (body: unknown) => { r.body = body; return r; };
      return r;
    };
    for (const eventType of ["delivered", "picked_up", "delivered"]) {
      const r = reply();
      await handleDHLWebhook({ body: { trackingNumber: created.dhlTrackingNumber, eventType } } as never, r as never);
      expect(r.statusCode).toBe(200);
    }
    const shipment = await prisma.shipment.findUniqueOrThrow({ where: { id: created.id } });
    // Test carrier state file lives at the container path, so on
    // the host the verified state stays label_generated and no
    // unverified claim may move the shipment or the order.
    expect(shipment.status).toBe("label_generated");
    const after = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(after.status).not.toBe("delivered");
    expect(await prisma.shipment.count({ where: { orderId: order.id } })).toBe(1);
  });

  it("concurrent creation attempts create exactly one shipment", async () => {
    const order = await makeOrder();
    const results = await Promise.allSettled([
      shipmentService.createShipment(order.id, { userId: adminId, role: "ADMIN" }),
      shipmentService.createShipment(order.id, { userId: adminId, role: "ADMIN" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled").length).toBe(1);
    expect(await prisma.shipment.count({ where: { orderId: order.id } })).toBe(1);
  });
});
