import { beforeEach, describe, expect, it, vi } from 'vitest';

// Shipping VAT switch on the approved Rate Card path (P1A-1 rebase: the
// legacy estimator fixture is gone; tax base behavior is proven against
// an approved exact-match card with mocked settings, no DB writes).
// The 10% rate is a labelled TEST fixture, not a business value.
const state = vi.hoisted(() => ({ taxRate: 0.1, taxShipping: false }));
vi.mock('../../lib/prisma', () => ({
  prisma: {
    product: {
      findUnique: async () => ({
        id: 'p1', slug: 'p1', name: 'Synthetic box', productType: 'box',
        boxType: 'mailer-box', customisation: 'custom', moq: 30, thumbnail: null,
        status: 'published', catalogPreview: false, editorDefaults: {},
        baseSizes: [{ code: 'M', length: 30, width: 20, height: 10 }],
        sizeUnit: 'cm',
        minDimensions: { length: 5, width: 5, height: 2 },
        maxDimensions: { length: 60, width: 60, height: 40 },
      }),
    },
    productVariant: { findUnique: vi.fn() },
    productOption: { findMany: async () => [] },
    rateCard: {
      findMany: async () => [{
        id: 'rc1', productId: 'p1', materialCode: 'white', unitPrice: 10,
        currency: 'EGP', status: 'approved', minQuantity: null, maxQuantity: null,
        variantId: null, sizeCode: 'M', validFrom: null, validUntil: null,
        createdById: 'admin-a',
      }],
    },
  },
}));
vi.mock('../../modules/settings/tax-settings.service', () => ({
  getEffectiveTaxRate: async () => state.taxRate,
  getTaxShippingApplies: async () => state.taxShipping,
}));
vi.mock('../../modules/settings/shipping-rate-settings.service', () => ({
  getEffectiveShippingRates: async () => ({
    bands: [{ maxWeightKg: null, priceEgp: 50 }],
    dimensionalDivisor: 5000,
    surchargeThresholdKg: 5,
    surchargePerKgEgp: 0,
  }),
}));

import { pricingService } from './pricing.service';

const round2 = (n: number) => Math.round(n * 100) / 100;
const req = { productId: 'p1', quantity: 100, config: { material: 'white', size: 'M' } };

beforeEach(() => {
  state.taxRate = 0.1;
  state.taxShipping = false;
});

describe('approved card tax base', () => {
  it('switch OFF: tax is on the subtotal alone', async () => {
    const q = await pricingService.quoteCatalog(req);
    expect(q.breakdown.subtotal).toBe(1000);
    expect(q.breakdown.shippingEstimate).toBeGreaterThan(0);
    expect(q.breakdown.tax).toBe(round2(q.breakdown.subtotal * 0.1));
    expect(q.breakdown.total).toBe(
      round2(q.breakdown.subtotal + q.breakdown.tax + q.breakdown.shippingEstimate)
    );
  });

  it('switch ON: tax is on subtotal + shipping, rounded once', async () => {
    state.taxShipping = true;
    const q = await pricingService.quoteCatalog(req);
    expect(q.breakdown.tax).toBe(
      round2((q.breakdown.subtotal + q.breakdown.shippingEstimate) * 0.1)
    );
  });

  it('switch ON charges strictly more than OFF when shipping is positive', async () => {
    const off = await pricingService.quoteCatalog(req);
    state.taxShipping = true;
    const on = await pricingService.quoteCatalog(req);
    expect(on.breakdown.subtotal).toBe(off.breakdown.subtotal);
    expect(on.breakdown.tax).toBeGreaterThan(off.breakdown.tax);
  });

  it('VAT off: tax is zero', async () => {
    state.taxRate = 0;
    state.taxShipping = true;
    const q = await pricingService.quoteCatalog(req);
    expect(q.breakdown.tax).toBe(0);
  });

  it('generic calculatePrice has no tax base: QUOTE_REQUIRED', async () => {
    const err: any = await pricingService
      .calculatePrice({
        productType: 'box', quantity: 500,
        dimensions: { length: 300, width: 200, height: 100, unit: 'mm' },
        materialCode: 'white',
      })
      .then(() => null, (e) => e);
    expect(err?.reason).toBe('QUOTE_REQUIRED');
  });
});
