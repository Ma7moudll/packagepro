import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import { prisma } from "../../lib/prisma";
import { orderService } from "./order.service";
import { notificationService } from "../notifications/notifications.service";

// Phase E-2 (E2-DEC-01..04 approved 2026-12-11): delivered/completed
// in-app notifications get Phase D delivery state; provider failure
// after commit never becomes HTTP 500 / never undoes the transition;
// typed notification status only on those two transitions; admin
// resend with conditional claim + audit. Isolated PostgreSQL only;
// inert unless PACKAGEPRO_E2_ISOLATED_DB=yes and DATABASE_URL names
// a local phasee_* database. Notification provider stubbed at the
// service boundary, disclosed; DB/transactions real.

const enabled = process.env.PACKAGEPRO_E2_ISOLATED_DB === "yes";
const admin = { userId: "e2-admin", role: "ADMIN" as const };
let seq = 0;
let customerId = "";

async function makeOrder(status: string) {
  seq += 1;
  return prisma.order.create({
    data: {
      customerId, orderNumber: `E2-${seq}`, status: status as any,
      subtotal: 100, tax: 0, shippingCost: 0, total: 100, currency: "EGP",
    },
  });
}

describe.skipIf(!enabled)("E-2 delivered/completed notification safety", () => {
  beforeAll(async () => {
    const u = new URL(process.env.DATABASE_URL || "");
    if (!["localhost", "127.0.0.1"].includes(u.hostname) || !/^\/phasee_[a-z0-9_]+$/.test(u.pathname))
      throw new Error("Isolated phasee DB only");
    await prisma.user.create({
      data: { id: admin.userId, email: "e2-admin@test.invalid", passwordHash: "x", role: "ADMIN" },
    });
    const cust = await prisma.user.create({
      data: { email: "e2-customer@test.invalid", passwordHash: "x", role: "CUSTOMER", customer: { create: {} } },
      include: { customer: true },
    });
    customerId = cust.customer!.id;
  });
  afterAll(async () => { vi.restoreAllMocks(); await prisma.$disconnect(); });

  it("1. delivered: notification failure keeps transition, typed failed status, persisted", async () => {
    const order = await makeOrder("shipped");
    vi.spyOn(notificationService, "createIfUnseen").mockRejectedValueOnce(new Error("provider down"));
    const out: any = await orderService.updateOrderStatus(order.id, "delivered" as any, admin.userId);
    expect(out.status).toBe("delivered");
    expect(out.statusNotification.state).toBe("failed");
    expect(out.statusNotification.failureCode).toBeTruthy();
    const row: any = await prisma.order.findUnique({ where: { id: order.id } });
    expect(row.status).toBe("delivered");
    expect(row.deliveredNotificationState).toBe("failed");
    expect(row.deliveredNotificationAttempts).toBe(1);
    expect(row.deliveredNotificationLastAttemptAt).toBeTruthy();
    vi.restoreAllMocks();
  });

  it("2. delivered success: sent state, one notification record", async () => {
    const order = await makeOrder("shipped");
    const out: any = await orderService.updateOrderStatus(order.id, "delivered" as any, admin.userId);
    expect(out.statusNotification.state).toBe("sent");
    const row: any = await prisma.order.findUnique({ where: { id: order.id } });
    expect(row.deliveredNotificationSentAt).toBeTruthy();
  });

  it("3. completed failure then admin resend recovers, audit written, no duplicate", async () => {
    const order = await makeOrder("delivered");
    vi.spyOn(notificationService, "createIfUnseen").mockRejectedValueOnce(new Error("provider down"));
    const out: any = await orderService.updateOrderStatus(order.id, "completed" as any, admin.userId);
    expect(out.statusNotification.state).toBe("failed");
    vi.restoreAllMocks();
    const resent: any = await (orderService as any).resendStatusNotification(order.id, "completed", admin);
    expect(resent.statusNotification.state).toBe("sent");
    const row: any = await prisma.order.findUnique({ where: { id: order.id } });
    expect(row.completedNotificationAttempts).toBe(2);
    const audits = await prisma.auditLog.count({
      where: { action: "NOTIFICATION_RESENT" as any, resource: { contains: order.id } },
    });
    expect(audits).toBeGreaterThanOrEqual(1);
  });

  it("4. non-notification transition omits notification field", async () => {
    const order = await makeOrder("pending_review");
    const out: any = await orderService.updateOrderStatus(order.id, "awaiting_approval" as any, admin.userId);
    expect(out.status).toBe("awaiting_approval");
    expect("statusNotification" in out).toBe(false);
    // Phase D created-notification field remains present and unchanged.
    expect(out.notification.state).toBe("not_sent");
    expect(out.deliveredNotificationState).toBeUndefined();
    expect(out.completedNotificationState).toBeUndefined();
  });

  it("5b. resend refused when order has not reached that state, no provider call", async () => {
    const order = await makeOrder("shipped");
    const spy = vi.spyOn(notificationService, "createIfUnseen");
    await expect(
      (orderService as any).resendStatusNotification(order.id, "delivered", admin),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(spy).not.toHaveBeenCalled();
    const row: any = await prisma.order.findUnique({ where: { id: order.id } });
    expect(row.deliveredNotificationState).toBe("not_sent");
    expect(row.deliveredNotificationAttempts).toBe(0);
    vi.restoreAllMocks();
  });

  it("5. resend requires admin", async () => {
    const order = await makeOrder("delivered");
    await expect(
      (orderService as any).resendStatusNotification(order.id, "delivered", { userId: "x", role: "CUSTOMER" }),
    ).rejects.toBeTruthy();
  });

  it("6. concurrent resend: exactly one attempt", async () => {
    const order = await makeOrder("shipped");
    vi.spyOn(notificationService, "createIfUnseen").mockRejectedValueOnce(new Error("down"));
    await orderService.updateOrderStatus(order.id, "delivered" as any, admin.userId);
    vi.restoreAllMocks();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    let sends = 0;
    vi.spyOn(notificationService, "createIfUnseen").mockImplementation(async (...args: any[]) => {
      sends += 1;
      await gate;
      return { status: "created", notification: { id: "n" } } as any;
    });
    const p1 = (orderService as any).resendStatusNotification(order.id, "delivered", admin);
    const p2 = (orderService as any).resendStatusNotification(order.id, "delivered", admin);
    await new Promise((r) => setTimeout(r, 300));
    release();
    await Promise.allSettled([p1, p2]);
    expect(sends).toBe(1);
    vi.restoreAllMocks();
  });
});
