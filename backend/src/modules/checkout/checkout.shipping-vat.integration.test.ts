import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../lib/prisma';
import { cartService } from '../cart/cart.service';
import { checkoutService } from './checkout.service';
import { clearTaxSettingCache } from '../settings/tax-settings.service';
import { clearBankTransferSettingCache } from '../settings/bank-transfer-settings.service';
import { resetPaymentProviderForTests } from '../../integrations/payments/registry';

// End to end on real Postgres with the SEEDED catalogue: a two-line cart is
// priced, checked out through the manual bank-transfer provider, and the stored
// order totals are compared with the cart summary, with the shipping VAT switch
// OFF and ON. The test rate (10%) is a labelled fixture, not a business value.
const RATE = 10;
const round2 = (n: number) => Math.round(n * 100) / 100;
const address = { name: 'Synthetic', phone: 'synthetic-only', street: 'Test', city: 'Cairo', postalCode: '00000', country: 'EG' };

describe('cart, checkout and order totals with the shipping VAT switch', () => {
  const tag = `t99e2e-${Date.now()}`;
  let slug = '';
  let productId = '';
  let variantId = '';
  let moq = 1;
  let seededConfig: Record<string, string> = {};
  let originalTaxRow: any;
  const users: string[] = [];

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL || '');
    if (!['127.0.0.1', 'localhost'].includes(url.hostname) || process.env.NODE_ENV !== 'test') {
      throw new Error('fixtures require a local isolated test database');
    }
    process.env.PAYMENT_PROVIDER = 'bank_transfer';
    process.env.BANK_TRANSFER_ACCOUNT_DETAILS = 'TEST-ONLY details';
    resetPaymentProviderForTests();
    clearBankTransferSettingCache();
    const product = await prisma.product.findFirst({ where: { boxType: 'mailer-box', sizeUnit: 'cm', isActive: true } });
    if (!product) throw new Error('seeded cm mailer product not found');
    slug = product.slug; productId = product.id; moq = product.moq;
    const variant = await prisma.productVariant.findFirst({ where: { productId: product.id, isActive: true }, orderBy: [{ isDefault: 'desc' }, { sku: 'asc' }] });
    if (!variant) throw new Error('seeded variant not found');
    variantId = variant.id;
    const options = await prisma.productOption.findMany({ where: { productId: product.id }, include: { values: true } });
    for (const opt of options) {
      const v = opt.values.find((x: any) => x.isDefault) ?? opt.values[0];
      if (opt.required && v) seededConfig[opt.key] = v.value;
    }
    originalTaxRow = await prisma.taxSetting.findUnique({ where: { id: 'singleton' } });
  });

  afterAll(async () => {
    delete process.env.PAYMENT_PROVIDER;
    delete process.env.BANK_TRANSFER_ACCOUNT_DETAILS;
    resetPaymentProviderForTests();
    if (originalTaxRow) await prisma.taxSetting.upsert({ where: { id: 'singleton' }, create: originalTaxRow, update: originalTaxRow });
    else await prisma.taxSetting.deleteMany({});
    clearTaxSettingCache();
    for (const userId of users) {
      const c = await prisma.customer.findUnique({ where: { userId } });
      if (c) {
        await prisma.cart.deleteMany({ where: { customerId: c.id } });
        const orders = await prisma.order.findMany({ where: { customerId: c.id }, select: { id: true } });
        const ids = orders.map((o) => o.id);
        await prisma.payment.deleteMany({ where: { orderId: { in: ids } } });
        await prisma.checkoutRequestKey.deleteMany({ where: { customerId: c.id } });
        await prisma.checkoutAttempt.deleteMany({ where: { customerId: c.id } });
        await prisma.orderItem.deleteMany({ where: { orderId: { in: ids } } });
        await prisma.order.deleteMany({ where: { id: { in: ids } } });
      }
    }
    await prisma.user.deleteMany({ where: { email: { startsWith: tag } } });
  });

  async function run(taxShipping: boolean, n: number, withVariant = true) {
    await prisma.taxSetting.upsert({
      where: { id: 'singleton' },
      create: { id: 'singleton', enabled: true, ratePercent: RATE, taxShipping },
      update: { enabled: true, ratePercent: RATE, taxShipping },
    });
    clearTaxSettingCache();
    const user = await prisma.user.create({ data: { email: `${tag}-${n}@example.test`, passwordHash: 'x', role: 'CUSTOMER' } });
    users.push(user.id);
    const customer = await prisma.customer.create({ data: { userId: user.id } });
    for (const [qty, dims] of [
      [moq, { length: 30, width: 20, height: 10, unit: 'cm' as const }],
      [moq * 2, { length: 25, width: 18, height: 8, unit: 'cm' as const }],
    ] as const) {
      await cartService.addItem(customer.id, { productType: 'box', productId, ...(withVariant ? { variantId } : {}), quantity: qty, dimensions: dims, config: seededConfig });
    }
    const cart = await cartService.getCart(customer.id);
    await checkoutService.checkout(customer.id, { customerId: customer.id, shippingAddress: address, requestKey: `${tag}-key-${n}-0123456789` });
    const order = await prisma.order.findFirstOrThrow({ where: { customerId: customer.id } });
    return { cart, order };
  }

  it('switch OFF: tax is on the subtotal; order equals the cart', async () => {
    const { cart, order } = await run(false, 1);
    expect(cart.summary.shipping).toBeGreaterThan(0);
    expect(Number(order.subtotal)).toBe(cart.summary.subtotal);
    expect(Number(order.tax)).toBe(cart.summary.tax);
    expect(Number(order.shippingCost)).toBe(cart.summary.shipping);
    expect(Number(order.total)).toBe(cart.summary.total);
    expect(Math.abs(cart.summary.tax - cart.summary.subtotal * (RATE / 100))).toBeLessThanOrEqual(0.02);
  });

  it('switch ON: tax is on subtotal + shipping; cart, order and total agree; strictly more than OFF', async () => {
    const off = await run(false, 2);
    const on = await run(true, 3);
    expect(on.cart.summary.subtotal).toBe(off.cart.summary.subtotal);
    expect(on.cart.summary.shipping).toBe(off.cart.summary.shipping);
    expect(Number(on.order.subtotal)).toBe(on.cart.summary.subtotal);
    expect(Number(on.order.tax)).toBe(on.cart.summary.tax);
    expect(Number(on.order.shippingCost)).toBe(on.cart.summary.shipping);
    expect(Number(on.order.total)).toBe(on.cart.summary.total);
    expect(on.cart.summary.total).toBe(round2(on.cart.summary.subtotal + on.cart.summary.tax + on.cart.summary.shipping));
    // two lines, each rounded once: within 2 cents of the whole-cart formula
    const expectedTax = (on.cart.summary.subtotal + on.cart.summary.shipping) * (RATE / 100);
    expect(Math.abs(on.cart.summary.tax - expectedTax)).toBeLessThanOrEqual(0.03);
    expect(on.cart.summary.tax).toBeGreaterThan(off.cart.summary.tax);
  });

  // The simple flow sends custom-dimension lines with a productId and NO variantId.
  // Cart and order must price them with the same catalogue engine.
  it.each([false, true])('line with productId and no variantId: order equals cart (shipping VAT %s)', async (on) => {
    const { cart, order } = await run(on, on ? 5 : 4, false);
    expect(Number(order.subtotal)).toBe(cart.summary.subtotal);
    expect(Number(order.tax)).toBe(cart.summary.tax);
    expect(Number(order.shippingCost)).toBe(cart.summary.shipping);
    expect(Number(order.total)).toBe(cart.summary.total);
  });
});
