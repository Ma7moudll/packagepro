import { beforeEach, describe, expect, it, vi } from 'vitest';

// T160 F-13 / T178 — the public catalog quote must not trust a
// caller-supplied taxRate. The rate is decided server-side: the pricing
// engine falls back to getEffectiveTaxRate() (the admin VAT setting)
// when no rate is passed, and the catalog controller no longer declares
// or forwards a caller rate (an undeclared field is stripped by zod).
//
// Mocked-prisma unit style, mirroring tax-settings.test.ts. The rates
// below (14% / 25%) are FIXTURES, not business values: the business
// rate is set from the admin page and never hardcoded.
//
// Fixture arithmetic, derived from the calculation module's formulas:
//   box 30x20x10 cm -> surfaceArea = 2*(600+300+200) = 2200 cm2
//   material 0.05 EGP/cm2 -> 110/unit; legacy conversion box/medium:
//   8 * max(1, 2200/1000) * 1 * 100 = 1760 -> 17.6/unit
//   raw unit 127.6; x100 = 12760; margin 0.3 (no rules -> engine
//   default) -> 3828; subtotal = 16588
//   shipping: 100 x 0.1 kg = 10 kg -> base 100, chargeable 10 -> +50 = 150
//   tax (shipping VAT off in the fixture) = subtotal x rate
//   total = subtotal + tax + 150

const TEST_RATE_PERCENT = 14;
const CHANGED_RATE_PERCENT = 25;
const SUBTOTAL = 16588;

const db = vi.hoisted(() => ({
  taxSettingRow: null as any,
}));

vi.mock('../../lib/prisma', () => {
  const product = {
    id: 'prod-fixture',
    slug: 'fixture-box',
    name: 'Fixture Box',
    productType: 'box',
    boxType: 'mailer',
    customisation: 'none',
    moq: 50,
    status: 'published',
    catalogPreview: false,
    isActive: true,
    editorDefaults: {},
    baseSizes: [{ code: 'M', length: 30, width: 20, height: 10 }],
    minDimensions: {},
    maxDimensions: {},
    sizeUnit: 'cm',
    thumbnail: null,
  };
  const material = {
    code: 'fixture-mat',
    name: 'Fixture Material',
    unitPrice: 0.05,
    currency: 'EGP',
    isActive: true,
  };
  return {
    prisma: {
      taxSetting: { findUnique: vi.fn(async () => db.taxSettingRow) },
      shippingRateSetting: { findUnique: vi.fn(async () => null) },
      product: {
        findUnique: vi.fn(async ({ where }: any) =>
          where.slug === product.slug || where.id === product.id ? product : null,
        ),
      },
      productOption: { findMany: vi.fn(async () => []) },
      // Approved exact-match card: unit 165.88 x 100 = SUBTOTAL below.
      rateCard: { findMany: vi.fn(async () => [{
        id: 'rc-fixture', productId: 'prod-fixture', materialCode: 'fixture-mat',
        unitPrice: 165.88, currency: 'EGP', status: 'approved',
        minQuantity: null, maxQuantity: null, variantId: null, sizeCode: 'M',
        validFrom: null, validUntil: null, createdById: 'admin-a',
      }]) },
      productVariant: { findUnique: vi.fn(async () => null) },
      material: {
        findMany: vi.fn(async () => [material]),
        findUnique: vi.fn(async ({ where }: any) =>
          where.code === material.code ? material : null,
        ),
      },
      pricingRule: {
        findFirst: vi.fn(async () => null),
        // Explicit margin rule: the engine no longer defaults a margin when
        // none exists. 0.3 keeps these fixtures' asserted totals unchanged.
        // where-aware so discount_tier and scoped lookups stay empty.
        findMany: vi.fn(async ({ where }: any) =>
          where?.ruleType === 'margin'
            ? [{ ruleType: 'margin', value: 0.3, minQuantity: null, maxQuantity: null }]
            : []),
      },
    },
  };
});

import { catalogController } from './catalog.controller';
import { clearTaxSettingCache } from '../settings/tax-settings.service';

const BASE_BODY = {
  quantity: 100,
  config: { material: 'fixture-mat', size: 'M' },
};

async function quote(body: Record<string, unknown>) {
  const reply: any = {
    payload: null,
    send(p: any) {
      this.payload = p;
      return this;
    },
  };
  await catalogController.quote(
    { params: { slug: 'fixture-box' }, body } as any,
    reply,
  );
  expect(reply.payload?.success).toBe(true);
  return reply.payload.data;
}

beforeEach(() => {
  db.taxSettingRow = {
    enabled: true,
    ratePercent: TEST_RATE_PERCENT,
    taxShipping: false,
  };
  clearTaxSettingCache();
});

describe('catalog quote tax rate (T178)', () => {
  it('ignores a caller-supplied taxRate of 0 and applies the server rate', async () => {
    const data = await quote({ ...BASE_BODY, taxRate: 0 });
    expect(data.breakdown.taxRate).toBe(0.14);
    expect(data.breakdown.tax).toBe(2322.32); // 16588 x 0.14
    expect(data.breakdown.total).toBe(19060.32);
  });

  it('ignores a caller-supplied taxRate of 0.99 and applies the server rate', async () => {
    const data = await quote({ ...BASE_BODY, taxRate: 0.99 });
    expect(data.breakdown.taxRate).toBe(0.14);
    expect(data.breakdown.tax).toBe(2322.32);
    expect(data.breakdown.total).toBe(19060.32);
  });

  it('produces the identical quote with and without a caller taxRate', async () => {
    const without = await quote({ ...BASE_BODY });
    const withRate = await quote({ ...BASE_BODY, taxRate: 0 });
    expect(withRate.breakdown).toEqual(without.breakdown);
    expect(withRate.totalPrice).toBe(without.totalPrice);
  });

  it('follows the server-side setting when the rate changes', async () => {
    db.taxSettingRow = {
      enabled: true,
      ratePercent: CHANGED_RATE_PERCENT,
      taxShipping: false,
    };
    clearTaxSettingCache();
    const data = await quote({ ...BASE_BODY, taxRate: 0 });
    expect(data.breakdown.taxRate).toBe(0.25);
    expect(data.breakdown.tax).toBe(4147); // 16588 x 0.25
    expect(data.breakdown.total).toBe(20885);
  });

  it('keeps the rate-independent chain unchanged (fixture arithmetic)', async () => {
    const data = await quote({ ...BASE_BODY });
    // Scoped to the public breakdown shape T182 currently exposes
    // (subtotal, tax, taxRate, shippingEstimate, total): this pins the
    // existing API shape for compatibility. The cost and margin internals
    // this test previously read (surfaceArea, materialCost, conversionCost,
    // marginAmount) are absent from the public surface, and their absence
    // is part of what is pinned.
    expect(data.breakdown.surfaceArea).toBeUndefined();
    expect(data.breakdown.materialCost).toBeUndefined();
    expect(data.breakdown.conversionCost).toBeUndefined();
    expect(data.breakdown.marginAmount).toBeUndefined();
    expect(data.breakdown.subtotal).toBe(SUBTOTAL);
    expect(data.breakdown.shippingEstimate).toBe(150);
    expect(data.breakdown.taxRate).toBe(0.14);
    expect(data.breakdown.tax).toBe(2322.32); // 16588 x 0.14
    expect(data.breakdown.total).toBe(19060.32); // 16588 + 2322.32 + 150
  });
});
