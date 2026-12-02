import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '../../lib/prisma';
import { cartService } from './cart.service';
import { pricingService } from '../../services/pricing-engine/pricing.service';

// Batch T72 — price parity for custom-dimension catalogue lines.
// A simple-flow line carries a productId and custom dimensions but
// NO variantId. Before the T72 fix, CartService.enrichItem priced
// such lines with the generic engine (its isCatalog required a
// variantId), so the cart contradicted the catalogue quote for the
// same configuration whenever product-scoped rules (conversion,
// margin, quantity tiers) existed. This test creates its own
// product + scoped rules and asserts, for two products and two
// quantities (one on a tier boundary), that the cart line equals
// the quote for the identical inputs. UNRUN in the authoring
// sandbox (no backend dependencies); the same logic was executed
// there against the real services with prisma stubbed (the T72
// parity harness, results in the T72 report).
describe('cart/quote parity for variant-less catalogue lines (T72)', () => {
  const suffix = `t72-${Date.now()}`;
  let customerId: string;
  let mailerId: string;
  let bagId: string;
  let materialCode: string;

  beforeAll(async () => {
    const subcategory = await prisma.productSubcategory.findFirstOrThrow();
    const user = await prisma.user.create({
      data: { email: `${suffix}@example.test`, passwordHash: 'x', role: 'CUSTOMER' },
    });
    const customer = await prisma.customer.create({ data: { userId: user.id } });
    customerId = customer.id;
    const material = await prisma.material.create({
      data: { code: `t72-kraft-${suffix}`, name: 'T72 Kraft', unitPrice: 12.5, currency: 'EGP', isActive: true },
    });
    materialCode = material.code;
    const mailer = await prisma.product.create({
      data: {
        subcategoryId: subcategory.id,
        slug: `t72-mailer-${suffix}`, name: 'T72 Mailer', productType: 'box', boxType: 'mailer',
        sizeUnit: 'cm', moq: 30, isActive: true,
        minDimensions: { length: 2, width: 2, height: 1 },
        maxDimensions: { length: 60, width: 50, height: 40 },
      },
    });
    mailerId = mailer.id;
    const bag = await prisma.product.create({
      data: {
        subcategoryId: subcategory.id,
        slug: `t72-bag-${suffix}`, name: 'T72 Bag', productType: 'bag', boxType: 'paper-bag',
        sizeUnit: 'cm', moq: 100, isActive: true,
        minDimensions: { length: 5, width: 5, height: 0 },
        maxDimensions: { length: 100, width: 80, height: 50 },
      },
    });
    bagId = bag.id;
    await prisma.pricingRule.createMany({
      data: [
        { scope: 'product', productType: 'box', scopeId: mailerId, ruleType: 'conversion', value: 140, isActive: true, validFrom: new Date('2020-01-01') },
        { scope: 'product', productType: 'box', scopeId: mailerId, ruleType: 'discount_tier', value: 0.9, minQuantity: 500, isActive: true, validFrom: new Date('2020-01-01') },
        { scope: 'product', productType: 'bag', scopeId: bagId, ruleType: 'margin', value: 0.35, isActive: true, validFrom: new Date('2020-01-01') },
        { scope: 'product', productType: 'bag', scopeId: bagId, ruleType: 'discount_tier', value: 0.95, minQuantity: 500, isActive: true, validFrom: new Date('2020-01-01') },
      ],
    });
  });

  afterAll(async () => {
    await prisma.cart.deleteMany({ where: { customerId } });
    await prisma.pricingRule.deleteMany({ where: { scopeId: { in: [mailerId, bagId] } } });
    await prisma.product.deleteMany({ where: { id: { in: [mailerId, bagId] } } });
    await prisma.material.deleteMany({ where: { code: materialCode } });
    await prisma.customer.deleteMany({ where: { id: customerId } });
    await prisma.user.deleteMany({ where: { email: `${suffix}@example.test` } });
  });

  const cases = [
    { name: 'mailer, mm dimensions, qty 250', productId: () => mailerId, productType: 'box' as const, quantity: 250, dimensions: { length: 300, width: 200, height: 100, unit: 'mm' as const } },
    { name: 'mailer, mm dimensions, qty 500 (tier boundary)', productId: () => mailerId, productType: 'box' as const, quantity: 500, dimensions: { length: 300, width: 200, height: 100, unit: 'mm' as const } },
    { name: 'bag, cm dimensions, qty 500 (tier boundary)', productId: () => bagId, productType: 'bag' as const, quantity: 500, dimensions: { length: 40, width: 30, height: 10, unit: 'cm' as const } },
    { name: 'bag, cm dimensions, qty 100', productId: () => bagId, productType: 'bag' as const, quantity: 100, dimensions: { length: 40, width: 30, height: 10, unit: 'cm' as const } },
  ];

  it.each(cases)('cart line equals the quote: $name', async (c) => {
    const productId = c.productId();
    const config = { material: materialCode, printSides: 'outside_only', finish: 'none' };
    const quote = await pricingService.quoteCatalog({
      productId, quantity: c.quantity, dimensions: c.dimensions, config,
    });
    await prisma.cart.deleteMany({ where: { customerId } });
    await cartService.addItem(customerId, {
      productType: c.productType, productId, quantity: c.quantity,
      dimensions: c.dimensions, materialCode, config,
    });
    const cart = await cartService.getCart(customerId);
    expect(cart.items).toHaveLength(1);
    const round2 = (n: number) => Math.round(n * 100) / 100;
    expect(cart.items[0].totalPrice).toBe(round2(quote.breakdown.subtotal));
    // The grand total may differ by at most the quote's own
    // unrounded totalPrice rounding (pricing.service returns
    // totalPrice unrounded; the cart rounds per component).
    expect(Math.abs(cart.summary.total - quote.totalPrice)).toBeLessThanOrEqual(0.02);
  });
});
