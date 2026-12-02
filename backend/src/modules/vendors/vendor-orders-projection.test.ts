import { describe, it, expect, vi } from 'vitest';
import fs from 'fs';
import path from 'path';

// GET /vendors/orders projection + bounded paging (faked Prisma and rbac: decision logic only, NOT real queries
// or HTTP). Policy: a vendor sees no customer totals, customer emails, metadata or other vendors' costs.
const state = vi.hoisted(() => ({ role: 'VENDOR' as string, rows: [] as any[], lastArgs: null as any }));
vi.mock('../../lib/prisma', () => ({
  prisma: {
    purchaseOrder: {
      findMany: async (args: any) => { state.lastArgs = args; return state.rows; },
      count: async () => state.rows.length,
    },
  },
}));
vi.mock('../../middleware/rbac', () => ({
  requireVendorProfile: async () => ({ user: { userId: 'u', role: state.role }, vendor: { id: 'v1' } }),
}));
import { vendorController } from './vendor.controller';

const row = () => ({
  id: 'po1', vendorCost: '100', printFileUrl: 'own.pdf',
  order: { id: 'o1', orderNumber: 'N1', status: 's', total: 'SECRET-TOTAL', subtotal: 'SECRET-TOTAL', shippingEmail: 'SECRET-EMAIL', shippingName: 'R', shippingPhone: '1', shippingAddress: { city: 'c', email: 'SECRET-EMAIL' }, metadata: { x: 'SECRET-META' }, items: [{ id: 'i', productType: 'box', quantity: 2, dimensions: {}, unitPrice: 'SECRET-TOTAL' }] },
});
const call = async (query: any = {}) => { let out: any; await vendorController.getVendorOrders({ query }, { send: (b: any) => { out = b; return b; } }); return out; };

describe('GET /vendors/orders', () => {
  it('vendor rows keep own PO + recipient, drop customer financials/emails/metadata', async () => {
    state.role = 'VENDOR'; state.rows = [row()];
    const out = await call();
    const j = JSON.stringify(out.data);
    expect(j.includes('SECRET')).toBe(false);
    expect(out.data[0].vendorCost).toBe('100');
    expect(out.data[0].order.shippingName).toBe('R');
    expect(out.data[0].order.items[0].quantity).toBe(2);
  });
  it('ADMIN acting for a vendor keeps the full rows (positive control)', async () => {
    state.role = 'ADMIN'; state.rows = [row()];
    expect(JSON.stringify((await call()).data).includes('SECRET-TOTAL')).toBe(true);
  });
  it('paging is bounded: huge, NaN and negative values fall back to safe ranges', async () => {
    state.role = 'VENDOR'; state.rows = [];
    await call({ limit: '1000000', page: '-4' });
    expect(state.lastArgs.take).toBe(100);
    expect(state.lastArgs.skip).toBe(0);
    await call({ limit: 'abc', page: 'x' });
    expect(state.lastArgs.take).toBe(20);
  });
  it('source pin: the projection is applied to the list', () => {
    const src = fs.readFileSync(path.join(__dirname, 'vendor.controller.ts'), 'utf8');
    expect(src.includes('projectPOForVendor(po)')).toBe(true);
  });
});
