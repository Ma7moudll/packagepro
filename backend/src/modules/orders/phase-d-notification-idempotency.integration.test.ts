import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import Fastify from "fastify";

// Phase D (DEC-5 + D-2 + DEC-6, approved by Mahmoud 2026-12-11):
// notification delivery safety + POST /orders idempotency.
// Real services against an isolated PostgreSQL database only;
// inert unless PACKAGEPRO_PHASED_ISOLATED_DB=yes and DATABASE_URL
// names a local phased_* database. The email provider and the
// carrier are stubbed at their module boundary (disclosed);
// every database row, transaction, lock and state transition is
// real. All rows are synthetic fixtures.

vi.mock("../../integrations/shipping/registry", () => ({
  getShippingProvider: () => ({
    createShipment: async () => ({
      trackingNumber: "PHASED-TRACK-1",
      labelUrl: "https://example.invalid/label.pdf",
      estimatedDeliveryDate: new Date(Date.now() + 86400000),
    }),
  }),
  resetShippingProviderForTests: () => {},
}));

import { prisma } from "../../lib/prisma";
import { poService } from "../purchase-orders/po.service";
import { shipmentService } from "../shipments/shipment.service";
import { orderService } from "./order.service";
import { orderRoutes } from "./order.routes";
import { emailService } from "../../services/email/email.service";
import { notificationService } from "../notifications/notifications.service";
import { jwtService } from "../auth/services/jwt.service";
import { httpErrorHandler } from "../../utils/http-error-handler";

const enabled = process.env.PACKAGEPRO_PHASED_ISOLATED_DB === "yes";
const admin = { userId: "", role: "ADMIN" as const };
let seq = 0;
let customerId = "";
let customerUserId = "";
let vendorId = "";

async function makeOrder(status = "vendor_confirmed") {
  seq += 1;
  return prisma.order.create({
    data: {
      customerId,
      orderNumber: `PD-${seq}`,
      status: status as any,
      subtotal: 100, tax: 0, shippingCost: 0, total: 100, currency: "EGP",
      shippingAddress: { name: "PD", phone: "0100", street: "s", city: "Cairo", postalCode: "11511", country: "EG" } as any,
    },
  });
}

async function makeDraftPO() {
  const order = await makeOrder();
  await prisma.orderPaymentTerms.create({
    data: { orderId: order.id, depositRequired: 0, depositBasis: "fixed_amount", currency: "EGP", setById: admin.userId },
  });
  seq += 1;
  const po = await prisma.purchaseOrder.create({
    data: {
      orderId: order.id, vendorId, poNumber: `PD-PO-${seq}`,
      status: "draft", vendorCost: 50, currency: "EGP", productType: "box",
      poDocumentUrl: "https://example.invalid/po.pdf",
    },
  });
  return { order, po };
}

const orderPayload = (qty = 10) => ({
  customerId,
  items: [{ productType: "box" as const, quantity: qty, dimensions: { length: 30, width: 20, height: 10, unit: "cm" as const } }],
  shippingAddress: { name: "PD", phone: "0100", street: "s", city: "Cairo", postalCode: "11511", country: "EG" },
});

describe.skipIf(!enabled)("Phase D notification safety + idempotency", () => {
  beforeAll(async () => {
    const u = new URL(process.env.DATABASE_URL || "");
    if (!["localhost", "127.0.0.1"].includes(u.hostname) || !/^\/phased_[a-z0-9_]+$/.test(u.pathname))
      throw new Error("Isolated phased DB only");
    const adminUser = await prisma.user.create({
      data: { email: "pd-admin@example.invalid", passwordHash: "x", role: "ADMIN" },
    });
    admin.userId = adminUser.id;
    const custUser = await prisma.user.create({
      data: { email: "pd-customer@example.invalid", passwordHash: "x", role: "CUSTOMER" },
    });
    customerUserId = custUser.id;
    const customer = await prisma.customer.create({ data: { userId: custUser.id } });
    customerId = customer.id;
    const vendorUser = await prisma.user.create({
      data: { email: "pd-vendor@example.invalid", passwordHash: "x", role: "VENDOR" },
    });
    const vendor = await prisma.vendor.create({
      data: { userId: vendorUser.id, companyName: "PD Vendor", address: "a", city: "Cairo", country: "EG", postalCode: "11511" },
    });
    vendorId = vendor.id;
    // Synthetic pricing fixture: bare productType lines price via
    // the heuristic engine, which requires an active material.
    await prisma.material.create({
      data: { name: "PD Board", code: "pd-board", unitPrice: 10, currency: "EGP", isActive: true },
    });
    await prisma.pricingRule.create({
      data: { productType: "box", ruleType: "margin", value: 20, scope: "productType", scopeId: null, isActive: true },
    });
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await prisma.$disconnect();
  });

  it("D2-1. PO email failure: send succeeds, failure persisted, resend recovers", async () => {
    const { po } = await makeDraftPO();
    const spy = vi.spyOn(emailService, "sendEmail").mockRejectedValueOnce(new Error("SMTP down"));
    const result: any = await poService.sendPO(po.id, admin);
    expect(result.status).toBe("pending");
    expect(result.sentAt).toBeTruthy();
    expect(result.notification.state).toBe("failed");
    const row: any = await prisma.purchaseOrder.findUnique({ where: { id: po.id } });
    expect(row.notificationState).toBe("failed");
    expect(row.notificationFailureCode).toBeTruthy();
    expect(row.notificationAttempts).toBe(1);
    // Resend with provider healthy again.
    spy.mockResolvedValue(undefined as any);
    const resent: any = await (poService as any).resendPONotification(po.id, admin);
    expect(resent.notification.state).toBe("sent");
    const row2: any = await prisma.purchaseOrder.findUnique({ where: { id: po.id } });
    expect(row2.notificationState).toBe("sent");
    expect(row2.notificationSentAt).toBeTruthy();
    // No duplicate PO/handshake from retry.
    expect(await prisma.purchaseOrder.count({ where: { id: po.id } })).toBe(1);
    expect(await prisma.handshake.count({ where: { poId: po.id } })).toBe(1);
    spy.mockRestore();
  });

  it("D2-2. concurrent PO resend: exactly one attempt owns the notification", async () => {
    const { po } = await makeDraftPO();
    const spy = vi.spyOn(emailService, "sendEmail").mockRejectedValueOnce(new Error("SMTP down"));
    await poService.sendPO(po.id, admin);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let sends = 0;
    spy.mockImplementation(async () => { sends += 1; await gate; });
    const p1 = (poService as any).resendPONotification(po.id, admin);
    const p2 = (poService as any).resendPONotification(po.id, admin).catch((e: any) => e);
    await new Promise((r) => setTimeout(r, 300));
    release();
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(sends).toBe(1);
    const states = [r1?.notification?.state, r2?.notification?.state ?? r2?.code ?? "conflict"];
    expect(states).toContain("sent");
    spy.mockRestore();
  });

  it("D2-3. shipment email failure: shipment stays committed, failure recoverable", async () => {
    const order = await makeOrder("ready_to_ship");
    seq += 1;
    await prisma.purchaseOrder.create({
      data: { orderId: order.id, vendorId, poNumber: `PD-PO-${seq}`, status: "confirmed", vendorCost: 50, currency: "EGP", productType: "box" },
    });
    const spy = vi.spyOn(emailService, "sendEmail")
      .mockResolvedValueOnce(undefined as any) // vendor label email ok
      .mockRejectedValueOnce(new Error("SMTP down")); // customer email fails
    const result: any = await shipmentService.createShipment(order.id, admin);
    expect(result.status).toBe("label_generated");
    expect(result.notifications.vendor.state).toBe("sent");
    expect(result.notifications.customer.state).toBe("failed");
    const freshOrder = await prisma.order.findUnique({ where: { id: order.id } });
    expect(freshOrder?.status).toBe("shipped");
    const row: any = await prisma.shipment.findUnique({ where: { orderId: order.id } });
    expect(row.customerNotificationState).toBe("failed");
    spy.mockResolvedValue(undefined as any);
    const resent: any = await (shipmentService as any).resendShipmentNotification(row.id, "customer", admin);
    expect(resent.notifications.customer.state).toBe("sent");
    expect(await prisma.shipment.count({ where: { orderId: order.id } })).toBe(1);
    spy.mockRestore();
  });

  it("D2-4. order-created notification failure: order committed, failure persisted", async () => {
    const spy = vi.spyOn(notificationService, "createIfUnseen").mockRejectedValueOnce(new Error("notify down"));
    const result: any = await orderService.createOrder(orderPayload() as any);
    expect(result.id).toBeTruthy();
    expect(result.notification.state).toBe("failed");
    const row: any = await prisma.order.findUnique({ where: { id: result.id } });
    expect(row).toBeTruthy();
    expect(row.createdNotificationState).toBe("failed");
    spy.mockRestore();
    const resent: any = await (orderService as any).resendOrderCreatedNotification(result.id, admin);
    expect(resent.notification.state).toBe("sent");
  });

  it("D3-1. same key + same payload replay returns original order, one row", async () => {
    const key = `pd-key-${Date.now()}-a`;
    const first: any = await (orderService as any).createOrder(orderPayload(), { idempotencyKey: key });
    const second: any = await (orderService as any).createOrder(orderPayload(), { idempotencyKey: key });
    expect(second.id).toBe(first.id);
    const rows = await (prisma as any).orderIdempotencyKey.findMany({ where: { key } });
    expect(rows.length).toBe(1);
    expect(rows[0].orderId).toBe(first.id);
  });

  it("D3-2. same key + different payload is a deterministic conflict", async () => {
    const key = `pd-key-${Date.now()}-b`;
    await (orderService as any).createOrder(orderPayload(10), { idempotencyKey: key });
    await expect(
      (orderService as any).createOrder(orderPayload(11), { idempotencyKey: key })
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it("D3-3. concurrent identical keyed requests create exactly one order", async () => {
    const key = `pd-key-${Date.now()}-c`;
    const before = await prisma.order.count({ where: { customerId } });
    const [a, b]: any[] = await Promise.all([
      (orderService as any).createOrder(orderPayload(), { idempotencyKey: key }),
      (orderService as any).createOrder(orderPayload(), { idempotencyKey: key }),
    ]);
    expect(a.id).toBe(b.id);
    const after = await prisma.order.count({ where: { customerId } });
    expect(after - before).toBe(1);
  });

  it("D3-4. no key keeps legacy behaviour (two orders)", async () => {
    const a: any = await orderService.createOrder(orderPayload() as any);
    const b: any = await orderService.createOrder(orderPayload() as any);
    expect(a.id).not.toBe(b.id);
  });

  it("HTTP. POST /orders Idempotency-Key replay + conflict", async () => {
    const app = Fastify();
    app.setErrorHandler(httpErrorHandler as any);
    await app.register(orderRoutes, { prefix: "/api" });
    const token = jwtService.generateAccessToken(customerUserId, "pd-customer@example.invalid", "CUSTOMER");
    const payload = {
      items: [{ productType: "box", quantity: 10, dimensions: { length: 30, width: 20, height: 10, unit: "cm" } }],
      shippingAddress: { name: "PD", phone: "0100", street: "s", city: "Cairo", postalCode: "11511", country: "EG" },
    };
    const key = `pd-http-${Date.now()}`;
    const r1 = await app.inject({ method: "POST", url: "/api/orders", headers: { authorization: `Bearer ${token}`, "idempotency-key": key }, payload });
    expect(r1.statusCode).toBe(201);
    const r2 = await app.inject({ method: "POST", url: "/api/orders", headers: { authorization: `Bearer ${token}`, "idempotency-key": key }, payload });
    expect(r2.statusCode).toBe(201);
    expect(JSON.parse(r2.body).data.id).toBe(JSON.parse(r1.body).data.id);
    const r3 = await app.inject({
      method: "POST", url: "/api/orders",
      headers: { authorization: `Bearer ${token}`, "idempotency-key": key },
      payload: { ...payload, items: [{ ...payload.items[0], quantity: 12 }] },
    });
    expect(r3.statusCode).toBe(409);
    await app.close();
  });
});
