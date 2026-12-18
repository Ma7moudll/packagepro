import { describe, it, expect, vi } from 'vitest';

// P1A-1: the generic estimator is shut down. These tests replace the
// legacy calculatePrice expectations (estimated box/bag prices and
// quantity discounts), which are no longer valid commercial behavior.
vi.mock('../../lib/prisma', () => ({
  prisma: {
    material: {
      findMany: async () => [
        { code: 'white', name: 'White', unitPrice: 2.5, currency: 'EGP', isActive: true },
      ],
    },
  },
}));

import { pricingService } from './pricing.service';

describe('PricingService legacy shutdown', () => {
  it.each(['box', 'bag', 'label'] as const)(
    'calculatePrice for %s returns QUOTE_REQUIRED with no number',
    async (productType) => {
      const err: any = await pricingService
        .calculatePrice({
          productType,
          quantity: 100,
          dimensions: { length: 20, width: 15, height: 10, unit: 'cm' },
          materialCode: 'white',
        })
        .then(() => null, (e) => e);
      expect(err?.reason).toBe('QUOTE_REQUIRED');
      expect(err?.statusCode).toBe(400);
    }
  );

  it('getMaterials exposes code/name/currency only, never the internal rate', async () => {
    const materials = await pricingService.getMaterials();
    expect(materials).toEqual([{ code: 'white', name: 'White', currency: 'EGP' }]);
    expect(JSON.stringify(materials).includes('2.5')).toBe(false);
  });
});
