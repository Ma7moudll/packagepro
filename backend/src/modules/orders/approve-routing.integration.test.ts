import { describe, it, expect, beforeAll } from 'vitest';
import { prisma } from '../../lib/prisma';
import { approvalService } from './approval.service';

let adminId = '';
let customerId = '';
let seq = 0;

async function makeOrder(opts: { quoteStatus?: string; deposit?: number; managed?: boolean; designPending?: boolean }) {
  seq += 1;
  let quoteId: string | undefined;
  if (opts.managed !== false) {
    const qr = await prisma.quoteRequest.create({
      data: { userId: adminId, productSlug: 'custom-mailer-box', quantity: 100, configuration: {}, status: 'ACCEPTED' },
    });
    const quote = await prisma.quote.create({
      data: {
        quoteRequestId: qr.id, lineItems: [], marginRate: 0.2, subtotal: 1000,
        marginAmount: 200, unitPrice: 12, totalPrice: 1200,
        validUntil: new Date(Date.now() + 7 * 86400000),
        status: (opts.quoteStatus ?? 'ACCEPTED') as never,
      },
    });
    quoteId = quote.id;
  }
  const order = await prisma.order.create({
    data: {
      customerId, orderNumber: `DEC-PO-01-${seq}-${Date.now()}`,
      subtotal: 1200, tax: 0, shippingCost: 0, total: 1200, currency: 'EGP',
      quoteId, status: 'pending_review',
    },
  });
  await prisma.orderPaymentTerms.create({
    data: { orderId: order.id, depositRequired: 600, depositBasis: 'percent_of_total', depositPercent: 0.5, setById: adminId },
  });
  if ((opts.deposit ?? 600) > 0) {
    await prisma.orderPaymentRecord.create({
      data: { orderId: order.id, amount: opts.deposit ?? 600, method: 'bank_transfer', reference: `dec-po-01-${order.id}`, recordedById: adminId },
    });
  }
  if (opts.designPending) {
    const design = await prisma.design.create({ data: { name: 'fixture', designData: {} } as never });
    await prisma.approvalRequest.create({
      data: {
        orderId: order.id, designId: design.id, status: 'pending',
        contentHash: 'fixture', designSnapshot: {}, printFileId: 'fixture', printSha256: 'fixture', printSnapshotUrl: 'fixture', expiresAt: new Date(Date.now() + 86400000),
      } as never,
    });
  }
  return order.id;
}

beforeAll(async () => {
  const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'rfq-admin@test.local' } });
  adminId = admin.id;
  const customer = await prisma.customer.upsert({
    where: { userId: admin.id }, update: {}, create: { userId: admin.id },
  });
  customerId = customer.id;
});

describe('DEC-PO-01 approveRouting', () => {
  it('success transitions and audits, no PO created', async () => {
    const orderId = await makeOrder({});
    await approvalService.approveRouting(orderId, { userId: adminId });
    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(order.status).toBe('ready_for_routing');
    const audits = await prisma.auditLog.findMany({ where: { resource: `order:${orderId}` } });
    expect(audits).toHaveLength(1);
    expect(await prisma.purchaseOrder.count({ where: { orderId } })).toBe(0);
  });
  it('rejects without deposit', async () => {
    const orderId = await makeOrder({ deposit: 0 });
    await expect(approvalService.approveRouting(orderId, { userId: adminId })).rejects.toThrow(/deposit/);
  });
  it('rejects without accepted quote', async () => {
    const orderId = await makeOrder({ quoteStatus: 'ISSUED' });
    await expect(approvalService.approveRouting(orderId, { userId: adminId })).rejects.toThrow(/ACCEPTED/);
  });
  it('rejects with pending design approval', async () => {
    const orderId = await makeOrder({ designPending: true });
    await expect(approvalService.approveRouting(orderId, { userId: adminId })).rejects.toThrow(/design approval/);
  });
  it('rejects non-managed order', async () => {
    const orderId = await makeOrder({ managed: false });
    await expect(approvalService.approveRouting(orderId, { userId: adminId })).rejects.toThrow(/managed-sourcing/);
  });
  it('rejects repeat approval', async () => {
    const orderId = await makeOrder({});
    await approvalService.approveRouting(orderId, { userId: adminId });
    await expect(approvalService.approveRouting(orderId, { userId: adminId })).rejects.toThrow(/cannot be routing-approved/);
  });
  it('concurrent approvals transition once', async () => {
    const orderId = await makeOrder({});
    const results = await Promise.allSettled([
      approvalService.approveRouting(orderId, { userId: adminId }),
      approvalService.approveRouting(orderId, { userId: adminId }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const audits = await prisma.auditLog.findMany({ where: { resource: `order:${orderId}` } });
    expect(audits).toHaveLength(1);
  });
});
