import { describe, it, expect, vi } from 'vitest';

// Public pricing surface (mocked prisma/settings: proves the projection, NOT the math). A caller of
// /pricing/calculate receives totals, tax and shipping, never cost or margin internals.
vi.mock('../../lib/prisma', () => ({
  prisma: {
    material: {
      findMany: async () => [{ code: 'KRAFT', name: 'Kraft', unitPrice: 2.5, currency: 'EGP', isActive: true }],
      findUnique: async () => ({ code: 'KRAFT', name: 'Kraft', unitPrice: 2.5, currency: 'EGP', isActive: true }),
    },
    pricingRule: { findMany: async () => [{ ruleType: 'margin', value: 0.3, minQuantity: null, maxQuantity: null }] },
  },
}));
vi.mock('../../modules/settings/tax-settings.service', () => ({
  getEffectiveTaxRate: async () => 0.14,
  getTaxShippingApplies: async () => false,
}));

import { pricingService } from './pricing.service';

const INTERNAL = ['materialCost', 'conversionCost', 'optionsMarkup', 'marginAmount', 'discountFactor', 'surfaceArea'];

describe('public pricing projection', () => {
  it('calculatePrice returns total + unit price and no cost/margin internals', async () => {
    const r = await pricingService.calculatePrice({
      productType: 'box',
      quantity: 10,
      dimensions: { length: 10, width: 10, height: 10, unit: 'cm' },
    });
    expect(typeof r.totalPrice).toBe('number');
    expect(r.unitPrice).toBe(Math.round((r.totalPrice / 10) * 100) / 100);
    for (const key of ['subtotal', 'tax', 'shippingEstimate', 'total']) {
      expect(typeof (r.breakdown as any)[key]).toBe('number');
    }
    const json = JSON.stringify(r);
    for (const leaked of INTERNAL) expect(json.includes(leaked)).toBe(false);
    // The material rate-card price is internal: the public material object has no price field.
    expect('unitPrice' in r.material).toBe(false);
    expect(json.includes('2.5')).toBe(false);
  });

  it('getQuantityPricing already returns quantity/total/unitPrice only', async () => {
    const rows = await pricingService.getQuantityPricing(
      { productType: 'box', dimensions: { length: 10, width: 10, height: 10, unit: 'cm' } },
      [10]
    );
    expect(Object.keys(rows[0]).sort()).toEqual(['quantity', 'total', 'unitPrice']);
  });
});
