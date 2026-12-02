import { describe, it, expect, vi, beforeEach } from 'vitest';

// T75 follow-up: who gets the bank-transfer instructions through getOrder.
// Prisma is mocked, so this proves the audience decision, not query shapes.
const m = vi.hoisted(() => ({ order: null as any, user: null as any }));
vi.mock('../../lib/prisma', () => ({
  prisma: {
    order: { findUnique: vi.fn(async () => m.order) },
    user: { findUnique: vi.fn(async () => m.user) },
  },
}));
import { orderService } from './order.service';

const order = () => ({
  id: 'o1',
  total: 4400,
  currency: 'EGP',
  approvalRequests: [],
  items: [],
  customer: { user: { id: 'cust-1' } },
  purchaseOrders: [{ vendor: { userId: 'vendor-1' } }],
  payment: {
    status: 'pending',
    metadata: { provider: 'bank_transfer', providerRef: 'bank-transfer-o1', instructions: 'IBAN TEST' },
  },
});

describe('getOrder bank-transfer details by reader', () => {
  beforeEach(() => { m.order = order(); });

  it('the order owner gets them', async () => {
    m.user = { id: 'cust-1', role: 'CUSTOMER' };
    const o = await orderService.getOrder('o1', 'cust-1');
    expect(o.manualPayment?.instructions).toBe('IBAN TEST');
  });

  it('an admin gets them', async () => {
    m.user = { id: 'admin-1', role: 'ADMIN' };
    const o = await orderService.getOrder('o1', 'admin-1');
    expect(o.manualPayment?.reference).toBe('bank-transfer-o1');
  });

  it('a vendor on one of the order purchase orders does not, anywhere in the payload', async () => {
    m.user = { id: 'vendor-1', role: 'VENDOR' };
    const o = await orderService.getOrder('o1', 'vendor-1');
    expect(o.manualPayment ?? null).toBeNull();
    expect(JSON.stringify(o)).not.toContain('IBAN TEST');
    expect(JSON.stringify(o)).not.toContain('bank-transfer-o1');
  });

  it('another customer is still refused', async () => {
    m.user = { id: 'cust-2', role: 'CUSTOMER' };
    await expect(orderService.getOrder('o1', 'cust-2')).rejects.toMatchObject({ statusCode: 404 });
  });
});
