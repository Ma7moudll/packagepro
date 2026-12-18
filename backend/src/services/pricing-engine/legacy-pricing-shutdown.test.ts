import { beforeEach, describe, expect, it, vi } from 'vitest';

// P1A-1 failing-first regression: no commercial price without one approved
// exact-match Rate Card. Legacy material/rule tables are mocked as present
// and priced, so any fallback would produce a number and fail these tests.
const mocks = vi.hoisted(() => ({
  product: vi.fn(),
  options: vi.fn(),
  rateCards: vi.fn(),
  materialUnique: vi.fn(),
  materialMany: vi.fn(),
  pricingRules: vi.fn(),
}));
vi.mock('../../lib/prisma', () => ({
  prisma: {
    product: { findUnique: mocks.product },
    productVariant: { findUnique: vi.fn() },
    productOption: { findMany: mocks.options },
    rateCard: { findMany: mocks.rateCards },
    material: { findUnique: mocks.materialUnique, findMany: mocks.materialMany },
    pricingRule: { findMany: mocks.pricingRules, findFirst: vi.fn(async () => null) },
  },
}));
vi.mock('../../modules/settings/tax-settings.service', () => ({
  getEffectiveTaxRate: async () => 0,
  getTaxShippingApplies: async () => false,
}));
vi.mock('../../modules/settings/shipping-rate-settings.service', () => ({
  getEffectiveShippingRates: async () => ({
    bands: [{ maxWeightKg: null, priceEgp: 0 }],
    dimensionalDivisor: 5000,
    surchargeThresholdKg: 5,
    surchargePerKgEgp: 0,
  }),
}));

import { pricingService } from './pricing.service';

const product = {
  id: 'p1', slug: 'p1', name: 'Synthetic box', productType: 'box',
  boxType: 'mailer-box', customisation: 'custom', moq: 30, thumbnail: null,
  status: 'published', catalogPreview: false, editorDefaults: {},
  baseSizes: [{ code: 'M', length: 20, width: 15, height: 10 }],
  sizeUnit: 'cm',
  minDimensions: { length: 5, width: 5, height: 2 },
  maxDimensions: { length: 60, width: 60, height: 40 },
};
const sizedReq = {
  productId: 'p1', quantity: 100, taxRate: 0,
  config: { material: 'white', size: 'M' },
};
const customReq = {
  productId: 'p1', quantity: 100, taxRate: 0,
  dimensions: { length: 21, width: 15, height: 10, unit: 'cm' as const },
  config: { material: 'white' },
};
const card = (over: Record<string, unknown> = {}) => ({
  id: 'rc1', productId: 'p1', materialCode: 'white', unitPrice: 10,
  currency: 'EGP', status: 'approved', minQuantity: null, maxQuantity: null,
  variantId: null, sizeCode: 'M', validFrom: null, validUntil: null,
  createdById: 'admin-a', ...over,
});
const legacyMaterial = { code: 'white', name: 'White', unitPrice: 0.01, currency: 'EGP', isActive: true };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.product.mockResolvedValue(product);
  mocks.options.mockResolvedValue([]);
  mocks.rateCards.mockResolvedValue([]);
  mocks.materialUnique.mockResolvedValue(legacyMaterial);
  mocks.materialMany.mockResolvedValue([legacyMaterial]);
  mocks.pricingRules.mockResolvedValue([
    { ruleType: 'margin', value: 0.3, minQuantity: null, maxQuantity: null },
  ]);
});

async function expectQuoteRequired(p: Promise<unknown>) {
  const err: any = await p.then(() => null, (e) => e);
  expect(err?.reason).toBe('QUOTE_REQUIRED');
  expect(err?.statusCode).toBe(400);
}

describe('P1A-1 legacy pricing shutdown', () => {
  it('no Rate Card at all -> QUOTE_REQUIRED, legacy tables not consulted for a price', async () => {
    await expectQuoteRequired(pricingService.quoteCatalog(sizedReq));
    expect(mocks.materialUnique).not.toHaveBeenCalled();
    expect(mocks.pricingRules).not.toHaveBeenCalled();
  });

  it.each(['draft', 'pending_approval', 'rejected', 'archived'])(
    'only a %s card -> QUOTE_REQUIRED', async (status) => {
      mocks.rateCards.mockResolvedValue([card({ status })]);
      await expectQuoteRequired(pricingService.quoteCatalog(sizedReq));
    });

  it('expired approved card -> QUOTE_REQUIRED', async () => {
    mocks.rateCards.mockResolvedValue([card({ validUntil: new Date('2020-01-01') })]);
    await expectQuoteRequired(pricingService.quoteCatalog(sizedReq));
  });

  it('custom dimensions do not match a null-size approved card', async () => {
    mocks.rateCards.mockResolvedValue([card({ sizeCode: null })]);
    await expectQuoteRequired(pricingService.quoteCatalog(customReq));
  });

  it('custom dimensions do not match a sized approved card either', async () => {
    mocks.rateCards.mockResolvedValue([card()]);
    await expectQuoteRequired(pricingService.quoteCatalog(customReq));
  });

  it('approved exact match still prices with the identical calculation', async () => {
    mocks.rateCards.mockResolvedValue([card()]);
    const r = await pricingService.quoteCatalog(sizedReq);
    expect(r.unitPrice).toBe(10);
    expect(r.breakdown.subtotal).toBe(1000);
    expect(r.totalPrice).toBe(1000);
    expect(r.tiers).toEqual([]);
    const json = JSON.stringify(r);
    for (const leaked of ['materialCost', 'marginAmount', 'conversionCost', 'supplier', 'priceDelta']) {
      expect(json.includes(leaked)).toBe(false);
    }
  });

  it('selectedMaterial alias is the priced material, not a fallback', async () => {
    mocks.options.mockResolvedValue([{
      key: 'material', label: 'Material', required: true,
      values: [{ value: 'white', label: 'White', priceDelta: null, priceType: 'per_unit', isDefault: false }],
    }]);
    mocks.rateCards.mockResolvedValue([card()]);
    const r = await pricingService.quoteCatalog({
      productId: 'p1', quantity: 100, taxRate: 0,
      config: { selectedMaterial: 'white', size: 'M' },
    });
    expect(r.material.code).toBe('white');
    expect(r.unitPrice).toBe(10);
  });

  it('unresolved material -> QUOTE_REQUIRED, never first active material', async () => {
    await expectQuoteRequired(pricingService.quoteCatalog({
      productId: 'p1', quantity: 100, taxRate: 0, config: { size: 'M' },
    }));
    expect(mocks.materialMany).not.toHaveBeenCalled();
  });

  it('published quote-only product stays QUOTE_REQUIRED (publish != pricing)', async () => {
    mocks.product.mockResolvedValue({
      ...product, editorDefaults: { readiness: { pricing: 'quote_required' } },
    });
    mocks.rateCards.mockResolvedValue([card()]);
    await expectQuoteRequired(pricingService.quoteCatalog(sizedReq));
  });

  it('generic calculatePrice returns QUOTE_REQUIRED with no number', async () => {
    await expectQuoteRequired(pricingService.calculatePrice({
      productType: 'box', quantity: 100,
      dimensions: { length: 20, width: 15, height: 10, unit: 'cm' },
      materialCode: 'white',
    }));
  });

  it('getQuantityPricing returns QUOTE_REQUIRED', async () => {
    await expectQuoteRequired(pricingService.getQuantityPricing({
      productType: 'box',
      dimensions: { length: 20, width: 15, height: 10, unit: 'cm' },
      materialCode: 'white',
    }, [100]));
  });
});
