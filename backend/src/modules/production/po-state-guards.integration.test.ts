import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { prisma } from "../../lib/prisma";
import { sampleService } from "../samples/sample.service";
import { productionService } from "./production.service";
import { poService } from "../purchase-orders/po.service";

// Phase E-1 (E-DEC-01 Option A, approved by Mahmoud 2026-12-11):
// companion PO-state guards. Approving a sample and writing
// production progress are refused with typed 409
// PO_CLOSED_FOR_PRODUCTION when the PO is cancelled or rejected;
// rejecting a sample stays allowed as record-keeping and never
// touches the run. Real services, isolated PostgreSQL only;
// inert unless PACKAGEPRO_E1_ISOLATED_DB=yes and DATABASE_URL
// names a local phasee_* database. Synthetic fixtures only.

const enabled = process.env.PACKAGEPRO_E1_ISOLATED_DB === "yes";
const admin = { userId: "e1-admin", role: "ADMIN" as const };
let seq = 0;
let customerId = "";
let vendorId = "";

async function makeRun(poStatus: string) {
  seq += 1;
  const order = await prisma.order.create({
    data: {
      customerId, orderNumber: `E1-${seq}`, status: "vendor_confirmed" as any,
      subtotal: 100, tax: 0, shippingCost: 0, total: 100, currency: "EGP",
    },
  });
  const po = await prisma.purchaseOrder.create({
    data: {
      orderId: order.id, vendorId, poNumber: `E1-PO-${seq}`,
      status: poStatus, vendorCost: 50, currency: "EGP", productType: "box",
    },
  });
  const production = await prisma.production.create({
    data: { poId: po.id, vendorId, status: "sample_production" as any },
  });
  const sample = await prisma.sample.create({
    data: { productionId: production.id, photoUrls: [] },
  });
  return { order, po, production, sample };
}

async function snapshot(ids: { order: any; po: any; production: any; sample: any }) {
  const [order, po, production, sample, events] = await Promise.all([
    prisma.order.findUnique({ where: { id: ids.order.id } }),
    prisma.purchaseOrder.findUnique({ where: { id: ids.po.id } }),
    prisma.production.findUnique({ where: { id: ids.production.id } }),
    prisma.sample.findUnique({ where: { id: ids.sample.id } }),
    prisma.auditLog.count({ where: { resource: { contains: ids.production.id } } }),
  ]);
  return JSON.stringify({ order, po, production, sample, events });
}

describe.skipIf(!enabled)("E-1 PO-state guards", () => {
  beforeAll(async () => {
    const u = new URL(process.env.DATABASE_URL || "");
    if (!["localhost", "127.0.0.1"].includes(u.hostname) || !/^\/phasee_[a-z0-9_]+$/.test(u.pathname))
      throw new Error("Isolated phasee DB only");
    await prisma.user.create({
      data: { id: admin.userId, email: "e1-admin@test.invalid", passwordHash: "x", role: "ADMIN" },
    });
    const cust = await prisma.user.create({
      data: { email: "e1-customer@test.invalid", passwordHash: "x", role: "CUSTOMER", customer: { create: {} } },
      include: { customer: true },
    });
    customerId = cust.customer!.id;
    const vend = await prisma.user.create({
      data: {
        email: "e1-vendor@test.invalid", passwordHash: "x", role: "VENDOR",
        vendor: { create: { companyName: "E1", address: "a", city: "Cairo", country: "EG", status: "verified" } },
      },
      include: { vendor: true },
    });
    vendorId = vend.vendor!.id;
  });
  afterAll(async () => { await prisma.$disconnect(); });

  it("1. approve sample on valid PO succeeds, run in_progress", async () => {
    const f = await makeRun("confirmed");
    const out = await sampleService.approveSample(f.sample.id, admin.userId, f.sample.submissionId, admin);
    expect(out.status).toBe("approved");
    const run = await prisma.production.findUnique({ where: { id: f.production.id } });
    expect(run!.status).toBe("in_progress");
  });

  it.each(["cancelled", "rejected"])("2/3. approve sample on %s PO: 409 PO_CLOSED_FOR_PRODUCTION, no partial write", async (poStatus) => {
    const f = await makeRun(poStatus);
    const before = await snapshot(f);
    await expect(
      sampleService.approveSample(f.sample.id, admin.userId, f.sample.submissionId, admin),
    ).rejects.toMatchObject({ statusCode: 409, reason: "PO_CLOSED_FOR_PRODUCTION" });
    expect(await snapshot(f)).toBe(before);
  });

  it("4. reject sample on valid PO keeps current behaviour", async () => {
    const f = await makeRun("confirmed");
    const out = await sampleService.rejectSample(f.sample.id, admin.userId, "redo", f.sample.submissionId, admin);
    expect(out.status).toBe("rejected");
    const run = await prisma.production.findUnique({ where: { id: f.production.id } });
    expect(run!.status).toBe("sample_production");
  });

  it.each(["cancelled", "rejected"])("5/6. reject sample on %s PO records rejection, run/PO/order unchanged", async (poStatus) => {
    const f = await makeRun(poStatus);
    const out = await sampleService.rejectSample(f.sample.id, admin.userId, "redo", f.sample.submissionId, admin);
    expect(out.status).toBe("rejected");
    const [run, po, order] = await Promise.all([
      prisma.production.findUnique({ where: { id: f.production.id } }),
      prisma.purchaseOrder.findUnique({ where: { id: f.po.id } }),
      prisma.order.findUnique({ where: { id: f.order.id } }),
    ]);
    expect(run!.status).toBe("sample_production");
    expect(po!.status).toBe(poStatus);
    expect(order!.status).toBe("vendor_confirmed");
  });

  it.each(["cancelled", "rejected"])("7/8. progress on %s PO: 409, no partial write", async (poStatus) => {
    const f = await makeRun(poStatus);
    const before = await snapshot(f);
    await expect(
      productionService.updateProgress(f.production.id, 40, undefined, admin),
    ).rejects.toMatchObject({ statusCode: 409, reason: "PO_CLOSED_FOR_PRODUCTION" });
    expect(await snapshot(f)).toBe(before);
  });

  it("9. progress on valid PO succeeds", async () => {
    const f = await makeRun("confirmed");
    await productionService.updateProgress(f.production.id, 40, undefined, admin);
    const run = await prisma.production.findUnique({ where: { id: f.production.id } });
    expect(run!.progressPercent).toBe(40);
  });

  it("10a. race approval-first: approval commits, cancellation refused by F3", async () => {
    const f = await makeRun("confirmed");
    const [approve, cancel] = await Promise.allSettled([
      sampleService.approveSample(f.sample.id, admin.userId, f.sample.submissionId, admin),
      poService.cancelPO(f.po.id, admin, "race"),
    ]);
    // Invariant: never (approved sample AND cancelled PO).
    const [sample, po] = await Promise.all([
      prisma.sample.findUnique({ where: { id: f.sample.id } }),
      prisma.purchaseOrder.findUnique({ where: { id: f.po.id } }),
    ]);
    expect(sample!.status === "approved" && po!.status === "cancelled").toBe(false);
    expect(approve.status === "fulfilled" || cancel.status === "fulfilled").toBe(true);
  });

  it("10b. race cancellation-first on legacy cancelled PO: approval refused 409", async () => {
    const f = await makeRun("cancelled");
    await expect(
      sampleService.approveSample(f.sample.id, admin.userId, f.sample.submissionId, admin),
    ).rejects.toMatchObject({ statusCode: 409, reason: "PO_CLOSED_FOR_PRODUCTION" });
    const sample = await prisma.sample.findUnique({ where: { id: f.sample.id } });
    expect(sample!.status).toBe("pending");
  });
});
