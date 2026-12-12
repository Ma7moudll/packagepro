import { describe, it, expect, beforeAll } from 'vitest';
import { prisma } from '../../lib/prisma';
import { poService } from './po.service';

let adminId = '';
let customerId = '';
let vendorId = '';
let seq = 0;

async function makeOrder(poStatuses: string[]) {
  seq += 1;
  const order = await prisma.order.create({
    data: {
      customerId, orderNumber: `DEC-PO-04-${seq}-${Date.now()}`,
      subtotal: 1200, tax: 0, shippingCost: 0, total: 1200, currency: 'EGP',
      status: 'ready_for_routing',
    },
  });
  const pos = [];
  for (const status of poStatuses) {
    pos.push(await prisma.purchaseOrder.create({
      data: {
        orderId: order.id, vendorId, poNumber: `DEC-PO-04-${seq}-${pos.length}-${Date.now()}`,
        status: status as never, vendorCost: 1000, currency: 'EGP',
      } as never,
    }));
  }
  return { orderId: order.id, pos };
}

beforeAll(async () => {
  const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'rfq-admin@test.local' } });
  adminId = admin.id;
  const customer = await prisma.customer.upsert({
    where: { userId: admin.id }, update: {}, create: { userId: admin.id },
  });
  customerId = customer.id;
  const vendorUser = await prisma.user.findUniqueOrThrow({ where: { email: 'rfq-vendor@test.local' } });
  const vendor = await prisma.vendor.findUniqueOrThrow({ where: { userId: vendorUser.id } });
  vendorId = vendor.id;
});

describe('DEC-PO-04 order status sync', () => {
  it('one confirmed with another pending stays ready_for_routing', async () => {
    const { orderId, pos } = await makeOrder(['pending', 'pending']);
    await poService.confirmPO(pos[0].id, { userId: adminId, role: 'ADMIN' });
    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(order.status).toBe('ready_for_routing');
  });
  it('last live confirmation moves to vendor_confirmed', async () => {
    const { orderId, pos } = await makeOrder(['confirmed', 'pending']);
    await poService.confirmPO(pos[1].id, { userId: adminId, role: 'ADMIN' });
    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(order.status).toBe('vendor_confirmed');
  });
  it('cancelled PO does not block', async () => {
    const { orderId, pos } = await makeOrder(['cancelled', 'pending']);
    await poService.confirmPO(pos[1].id, { userId: adminId, role: 'ADMIN' });
    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(order.status).toBe('vendor_confirmed');
  });
  it('repeat confirmation is refused without duplicate audit', async () => {
    const { orderId, pos } = await makeOrder(['pending']);
    await poService.confirmPO(pos[0].id, { userId: adminId, role: 'ADMIN' });
    await expect(poService.confirmPO(pos[0].id, { userId: adminId, role: 'ADMIN' })).rejects.toThrow();
    const audits = await prisma.auditLog.findMany({ where: { resource: `order:${orderId}` } });
    expect(audits).toHaveLength(1);
  });
  it('no production starts automatically', async () => {
    const { orderId, pos } = await makeOrder(['pending']);
    await poService.confirmPO(pos[0].id, { userId: adminId, role: 'ADMIN' });
    const runs = await prisma.production.count({ where: { poId: pos[0].id } });
    expect(runs).toBe(0);
  });
  it('concurrent last confirmations transition once', async () => {
    const { orderId, pos } = await makeOrder(['confirmed', 'pending']);
    const results = await Promise.allSettled([
      poService.confirmPO(pos[1].id, { userId: adminId, role: 'ADMIN' }),
      poService.confirmPO(pos[1].id, { userId: adminId, role: 'ADMIN' }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(order.status).toBe('vendor_confirmed');
    const audits = await prisma.auditLog.findMany({ where: { resource: `order:${orderId}` } });
    expect(audits).toHaveLength(1);
  });
  it('audit failure rolls back PO and order', async () => {
    const { orderId, pos } = await makeOrder(['pending']);
    await expect(
      poService.confirmPO(pos[0].id, { userId: 'nonexistent-user-id', role: 'ADMIN' }),
    ).rejects.toThrow();
    const po = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: pos[0].id } });
    const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    expect(po.status).toBe('pending');
    expect(order.status).toBe('ready_for_routing');
  });
});
