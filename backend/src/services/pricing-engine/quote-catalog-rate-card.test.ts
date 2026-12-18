import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  product: vi.fn(),
  options: vi.fn(),
  rateCards: vi.fn(),
  material: vi.fn(),
  pricingRules: vi.fn(),
}));
vi.mock('../../lib/prisma', () => ({
  prisma: {
    product: { findUnique: mocks.product },
    productVariant: { findUnique: vi.fn() },
    productOption: { findMany: mocks.options },
    rateCard: { findMany: mocks.rateCards },
    material: { findUnique: mocks.material, findMany: vi.fn(async () => []) },
    pricingRule: { findMany: mocks.pricingRules },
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
  id: 'test-prod-complete', slug: 'test-prod-complete', name: 'Synthetic complete box',
  productType: 'box', boxType: 'mailer-box', customisation: 'custom', moq: 30,
  thumbnail: null, isActive: true, status: 'published', catalogPreview: false,
  editorDefaults: {}, baseSizes: [{ code: 'M', length: 20, width: 15, height: 10 }], sizeUnit: 'cm',
  minDimensions: { length: 5, width: 5, height: 2 },
  maxDimensions: { length: 60, width: 60, height: 40 },
};
// Sized specification: custom dimensions are quote-only (P1A-1), so the
// approved exact match is pinned on the M base size.
const req = {
  productId: product.id, quantity: 100,
  config: { material: 'white', size: 'M' }, taxRate: 0,
};
const card = (over: Record<string, unknown> = {}) => ({
  id: 'rc1', productId: product.id, materialCode: 'white', unitPrice: 10,
  currency: 'EGP', status: 'approved', minQuantity: null, maxQuantity: null,
  variantId: null, sizeCode: 'M', validFrom: null, validUntil: null,
  createdById: 'admin-a', ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.product.mockResolvedValue(product);
  mocks.options.mockResolvedValue([]);
  mocks.material.mockResolvedValue(null); // no Material row: card must price alone
  mocks.pricingRules.mockResolvedValue([]);
});

describe('quoteCatalog approved Rate Card pricing (Phase 1 remediation)', () => {
  it('exact match with approved card produces the approved price, no cost/margin', async () => {
    mocks.rateCards.mockResolvedValue([card()]);
    const r = await pricingService.quoteCatalog(req);
    expect(r.unitPrice).toBe(10);
    expect(r.breakdown.subtotal).toBe(1000);
    expect(r.totalPrice).toBe(1000);
    const json = JSON.stringify(r);
    for (const leaked of ['materialCost', 'marginAmount', 'conversionCost', 'supplier']) {
      expect(json.includes(leaked)).toBe(false);
    }
  });

  it.each(['draft', 'pending_approval', 'rejected', 'archived'])(
    '%s card produces no commercial price (QUOTE_REQUIRED)',
    async (status) => {
      mocks.rateCards.mockResolvedValue([card({ status })]);
      const err: any = await pricingService.quoteCatalog(req).then(() => null, (e) => e);
      expect(err?.reason).toBe('QUOTE_REQUIRED');
      expect(err?.statusCode).toBe(400);
    }
  );

  it('no exact match (different material) returns QUOTE_REQUIRED, not 404', async () => {
    mocks.rateCards.mockResolvedValue([card()]);
    const err: any = await pricingService
      .quoteCatalog({ ...req, config: { material: 'kraft', size: 'M' } })
      .then(() => null, (e) => e);
    expect(err?.reason).toBe('QUOTE_REQUIRED');
    expect(err?.statusCode).toBe(400);
  });

  it('quantity outside the approved range returns QUOTE_REQUIRED', async () => {
    mocks.rateCards.mockResolvedValue([card({ minQuantity: 200, maxQuantity: 500 })]);
    const err: any = await pricingService.quoteCatalog(req).then(() => null, (e) => e);
    expect(err?.reason).toBe('QUOTE_REQUIRED');
  });

  it('specification mismatch (card approved for a size) returns QUOTE_REQUIRED', async () => {
    mocks.rateCards.mockResolvedValue([card({ sizeCode: 'L' })]);
    const err: any = await pricingService.quoteCatalog(req).then(() => null, (e) => e);
    expect(err?.reason).toBe('QUOTE_REQUIRED');
  });

  it('ambiguous approved cards return QUOTE_REQUIRED, never the lowest', async () => {
    mocks.rateCards.mockResolvedValue([card(), card({ id: 'rc2', unitPrice: 8 })]);
    const err: any = await pricingService.quoteCatalog(req).then(() => null, (e) => e);
    expect(err?.reason).toBe('QUOTE_REQUIRED');
  });

  it('expired approved card returns QUOTE_REQUIRED', async () => {
    mocks.rateCards.mockResolvedValue([card({ validUntil: new Date('2020-01-01') })]);
    const err: any = await pricingService.quoteCatalog(req).then(() => null, (e) => e);
    expect(err?.reason).toBe('QUOTE_REQUIRED');
  });
});
