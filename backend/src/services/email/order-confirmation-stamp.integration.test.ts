// T113b: the confirmationEmailSentAt stamp merges into order.metadata on a real
// Postgres and keeps the existing keys. Marker-scoped cleanup.
import { describe, it, expect, afterAll } from 'vitest';
import { prisma } from '../../lib/prisma';
import { orderService } from '../../modules/orders/order.service';
import { markConfirmationSent, loadOrderEmailData } from './order-confirmation.service';

describe('confirmationEmailSentAt stamp (real DB)', () => {
  const emails: string[] = [];
  afterAll(async () => {
    await prisma.order.deleteMany({ where: { customer: { user: { email: { in: emails } } } } });
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
  });
  it('merges the stamp, keeps language and shippingBreakdown, and loadOrderEmailData sees it', async () => {
    const email = `stamp-${Date.now().toString(36)}@test.local`;
    const user = await prisma.user.create({ data: { email, passwordHash: 'x', role: 'CUSTOMER', emailVerified: true } });
    emails.push(email);
    const customer = await prisma.customer.create({ data: { userId: user.id } });
    const o = await orderService.createOrder({
      customerId: customer.id, language: 'ar',
      items: [{ productType: 'box', quantity: 100, dimensions: { length: 20, width: 15, height: 10, unit: 'cm' } }],
      shippingAddress: { name: 'Stamp', phone: '+200000000', street: '1 St', city: 'Cairo', state: 'C', postalCode: '00000', country: 'EG' },
    });
    const before = await loadOrderEmailData(o.id);
    expect(before.confirmationEmailSentAt).toBeNull();
    expect(before.language).toBe('ar');
    await markConfirmationSent(o.id, before.orderMetadata);
    const after = await loadOrderEmailData(o.id);
    expect(typeof after.confirmationEmailSentAt).toBe('string');
    expect(after.language).toBe('ar');
    expect((after.orderMetadata as any).shippingBreakdown).toBeTruthy();
  });
});
