import { describe, it, expect, vi } from 'vitest';

// Public pricing surface after P1A-1: /pricing/calculate has no approved
// Rate Card identity, so it answers QUOTE_REQUIRED and exposes no number,
// cost, or margin. Materials expose names/currency only.
vi.mock('../../lib/prisma', () => ({
  prisma: {
    material: {
      findMany: async () => [{ code: 'KRAFT', name: 'Kraft', unitPrice: 2.5, currency: 'EGP', isActive: true }],
    },
  },
}));

import { pricingService } from './pricing.service';

describe('public pricing projection', () => {
  it('calculatePrice is QUOTE_REQUIRED, never an estimated total', async () => {
    const err: any = await pricingService
      .calculatePrice({
        productType: 'box',
        quantity: 10,
        dimensions: { length: 10, width: 10, height: 10, unit: 'cm' },
      })
      .then(() => null, (e) => e);
    expect(err?.reason).toBe('QUOTE_REQUIRED');
  });

  it('getQuantityPricing is QUOTE_REQUIRED', async () => {
    const err: any = await pricingService
      .getQuantityPricing(
        { productType: 'box', dimensions: { length: 10, width: 10, height: 10, unit: 'cm' } },
        [10]
      )
      .then(() => null, (e) => e);
    expect(err?.reason).toBe('QUOTE_REQUIRED');
  });

  it('materials carry no internal rate', async () => {
    const materials = await pricingService.getMaterials();
    expect(materials).toEqual([{ code: 'KRAFT', name: 'Kraft', currency: 'EGP' }]);
  });
});
