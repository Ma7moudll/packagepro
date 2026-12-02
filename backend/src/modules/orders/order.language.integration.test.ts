// T116: the checkout UI language is stored in order metadata (no migration)
// and an unknown value is never stored. Real DB; marker-scoped cleanup.
import { describe, it, expect, afterAll } from 'vitest';
import { prisma } from '../../lib/prisma';
import { orderService } from './order.service';

describe('order language metadata (createOrder)', () => {
  const marker = `LANG-${Date.now().toString(36)}`;
  const emails: string[] = [];
  async function customer() {
    const email = `${marker.toLowerCase()}-${Math.random().toString(36).slice(2, 7)}@test.local`;
    const user = await prisma.user.create({ data: { email, passwordHash: 'x', role: 'CUSTOMER', emailVerified: true } });
    emails.push(email);
    return prisma.customer.create({ data: { userId: user.id } });
  }
  const base = {
    items: [{ productType: 'box' as const, quantity: 100, dimensions: { length: 20, width: 15, height: 10, unit: 'cm' as const } }],
    shippingAddress: { name: 'Lang Test', phone: '+200000000', street: '1 Test St', city: 'Cairo', state: 'C', postalCode: '00000', country: 'EG' },
  };
  afterAll(async () => {
    await prisma.order.deleteMany({ where: { customer: { user: { email: { in: emails } } } } });
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
  });

  it.each(['ar', 'en'] as const)('stores %s', async (language) => {
    const c = await customer();
    const o = await orderService.createOrder({ customerId: c.id, ...base, language });
    const row = await prisma.order.findUniqueOrThrow({ where: { id: o.id } });
    expect((row.metadata as any).language).toBe(language);
    expect((row.metadata as any).shippingBreakdown).toBeTruthy(); // existing metadata survives
  });
  it('stores nothing when absent or invalid', async () => {
    const c = await customer();
    const a = await orderService.createOrder({ customerId: c.id, ...base });
    const b = await orderService.createOrder({ customerId: c.id, ...base, language: 'fr' as any });
    for (const o of [a, b]) {
      const row = await prisma.order.findUniqueOrThrow({ where: { id: o.id } });
      expect((row.metadata as any).language).toBeUndefined();
    }
  });
});
