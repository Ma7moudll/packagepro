import { beforeEach, describe, expect, it, vi } from 'vitest';

// T182b addition — the SIMPLE QUOTE's public shape (the user's decision):
// the public pricing routes may show the total, the unit price and the
// VAT line only. Subtotal and shipping stay hidden in the simple quote,
// and internal cost and margin fields stay out of every public response.
// The trim happens at the pricing controller's response construction —
// the pricing engine's internal result keeps every field for its other
// consumers (cart, orders, the catalog quote), proven by the
// service-layer leg below.
//
// POST /pricing/calculate returns, exactly:
//   data:        { totalPrice, unitPrice, breakdown, material,
//                  productType, quantity, dimensions }
//   breakdown:   { tax, taxRate, total }        (the VAT line + the total)
//   material:    { code, name, currency }       (the rate-card unitPrice
//                                                is an internal cost and
//                                                is NOT carried)
//   unitPrice:   totalPrice / quantity, rounded to 2dp (the catalog
//                quote's rounding of the same concept).
// POST /pricing/quantities already returned exactly
// { quantity, total, unitPrice } per row — no hidden or internal field,
// and no VAT line exists in that response; the legs below pin that
// compliant shape so it cannot leak later.
//
// Fixture arithmetic is the T182b fixture's (same geometry, mocked
// prisma): qty100 subtotal 16588, shipping 150; at the fixture setting
// of 14% (shipping VAT off): tax 2322.32, total 19060.32,
// unitPrice 190.6. The 14% is a FIXTURE, not a business value.

const TEST_RATE_PERCENT = 14;

const db = vi.hoisted(() => ({
  taxSettingRow: null as any,
}));

vi.mock('../../lib/prisma', () => {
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

import { pricingController } from './pricing.controller';
import { calculatePrice as engineCalculatePrice } from '../../services/pricing-engine/calculations';
import { clearTaxSettingCache } from '../settings/tax-settings.service';

const DIMENSIONS = { length: 30, width: 20, height: 10, unit: 'cm' };
const CALC_BODY = { productType: 'box', quantity: 100, dimensions: DIMENSIONS };
const QTY_BODY = { productType: 'box', dimensions: DIMENSIONS };

function makeReply() {
  const reply: any = {
    payload: null,
    send(p: any) {
      this.payload = p;
      return this;
    },
  };
  return reply;
}

async function calculate(body: Record<string, unknown>) {
  const reply = makeReply();
  await pricingController.calculatePrice({ body } as any, reply);
  expect(reply.payload?.success).toBe(true);
  return reply.payload.data;
}

async function quantities(body: Record<string, unknown>, qs: string) {
  const reply = makeReply();
  await pricingController.getQuantityPricing(
    { body, query: { quantities: qs } } as any,
    reply,
  );
  expect(reply.payload?.success).toBe(true);
  return reply.payload.data;
}

const keys = (o: Record<string, unknown>) => Object.keys(o).sort();

beforeEach(() => {
  db.taxSettingRow = {
    enabled: true,
    ratePercent: TEST_RATE_PERCENT,
    taxShipping: false,
  };
  clearTaxSettingCache();
});

describe('simple quote shape — POST /pricing/calculate (T182b addition)', () => {
  it('carries exactly the approved key set, nothing else', async () => {
    const data = await calculate({ ...CALC_BODY });
    expect(keys(data)).toEqual([
      'breakdown',
      'dimensions',
      'material',
      'productType',
      'quantity',
      'totalPrice',
      'unitPrice',
    ]);
    expect(keys(data.breakdown)).toEqual(['tax', 'taxRate', 'total']);
    expect(keys(data.material)).toEqual(['code', 'currency', 'name']);
  });

  it('hides subtotal and shipping and every internal cost/margin field', async () => {
    const data = await calculate({ ...CALC_BODY });
    for (const hidden of [
      'subtotal',
      'shippingEstimate',
      'surfaceArea',
      'materialCost',
      'conversionCost',
      'marginAmount',
    ]) {
      expect(data.breakdown).not.toHaveProperty(hidden);
    }
    expect(data.material).not.toHaveProperty('unitPrice');
    expect(data).not.toHaveProperty('subtotal');
  });

  it('keeps the approved values byte-identical to the untrimmed figures', async () => {
    const data = await calculate({ ...CALC_BODY });
    expect(data.totalPrice).toBe(19060.32);
    expect(data.breakdown.total).toBe(19060.32);
    expect(data.breakdown.tax).toBe(2322.32); // the VAT line: 16588 x 0.14
    expect(data.breakdown.taxRate).toBe(0.14);
    expect(data.unitPrice).toBe(190.6); // 19060.32 / 100, 2dp
  });

  it('keeps the necessary context echoes', async () => {
    const data = await calculate({ ...CALC_BODY });
    expect(data.productType).toBe('box');
    expect(data.quantity).toBe(100);
    expect(data.dimensions).toEqual(DIMENSIONS);
    expect(data.material.code).toBe('fixture-mat');
    expect(data.material.name).toBe('Fixture Material');
    expect(data.material.currency).toBe('EGP');
  });

  it('keeps the T182b tax behaviour on the trimmed shape', async () => {
    for (const taxRate of [0, 0.99]) {
      const data = await calculate({ ...CALC_BODY, taxRate });
      expect(data.breakdown.taxRate).toBe(0.14);
      expect(data.breakdown.tax).toBe(2322.32);
      expect(data.totalPrice).toBe(19060.32);
      expect(keys(data.breakdown)).toEqual(['tax', 'taxRate', 'total']);
    }
  });
});

describe('simple quote shape — POST /pricing/quantities (T182b addition)', () => {
  it('rows carry exactly quantity, total and unitPrice', async () => {
    const rows = await quantities({ ...QTY_BODY }, '100,250');
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(keys(row)).toEqual(['quantity', 'total', 'unitPrice']);
    }
    expect(rows[0]).toEqual({
      quantity: 100,
      total: 19060.32,
      unitPrice: 19060.32 / 100,
    });
    expect(rows[1]).toEqual({
      quantity: 250,
      total: 47299.76,
      unitPrice: 47299.76 / 250,
    });
  });
});

describe('the engine result itself is NOT trimmed (T182b addition)', () => {
  it('the pure engine calculatePrice still returns the full internal breakdown', () => {
    // In this tree the service method already projects to its public
    // breakdown (cost/margin internals are never returned), so the full
    // internal chain is pinned at the pure engine layer. The material
    // rate-card price is an engine input, not part of any response.
    const result = engineCalculatePrice(
      DIMENSIONS,
      'box',
      100,
      { code: 'fixture-mat', name: 'Fixture Material', unitPrice: 0.05, currency: 'EGP' },
      0.3,
      'medium',
      0.14,
      undefined,
      false
    );
    expect(keys(result as unknown as Record<string, unknown>)).toEqual([
      'conversionCost',
      'marginAmount',
      'materialCost',
      'shippingEstimate',
      'subtotal',
      'surfaceArea',
      'tax',
      'taxRate',
      'total',
    ]);
    expect(result.subtotal).toBe(16588);
    expect(result.shippingEstimate).toBe(150);
  });
});
