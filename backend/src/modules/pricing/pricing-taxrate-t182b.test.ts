import { beforeEach, describe, expect, it, vi } from 'vitest';

// T160 F-13 follow-up / T182b — the generic pricing routes
// (POST /pricing/calculate and POST /pricing/quantities) must not trust
// a caller-supplied taxRate, exactly as the catalog quote stopped doing
// in T178. The rate is decided server-side: the pricing engine falls
// back to getEffectiveTaxRate() (the admin VAT setting) when no rate is
// passed, and the pricing controller no longer declares a caller rate
// in its schema (an undeclared field is stripped by zod). One schema
// serves both routes — the quantities handler derives its own from it
// with .omit({ quantity: true }) — so the single removal closes both.
//
// Mocked-prisma unit style, mirroring catalog-quote-taxrate-t178.test.ts.
// The rates below (14% / 25%) are FIXTURES, not business values: the
// business rate is set from the admin page and never hardcoded.
//
// Fixture arithmetic, derived from the calculation module's formulas
// (generic path; the rate-independent figures agree with the T178
// catalog fixture, which uses the same geometry):
//   box 30x20x10 cm -> surfaceArea = 2*(600+300+200) = 2200 cm2
//   material 0.05 EGP/cm2; margin 0.3 (no rules -> engine default)
//   qty 100: material 2200*0.05*100 = 11000; conversion box/medium
//     8 * max(1, 2200/1000) * 1 (qty<250) * 100 = 1760; base 12760;
//     margin 3828; subtotal 16588; shipping: 100x0.1 = 10 kg -> base 100,
//     chargeable max(10, 6000/5000) = 10 -> +50 = 150
//   qty 250: material 27500; conversion 8 * 2.2 * 0.95 * 250 = 4180;
//     base 31680; margin 9504; subtotal 41184; shipping: 25 kg -> base
//     150, chargeable 25 -> +200 = 350
//   tax (shipping VAT off in the fixture) = subtotal x rate
//   total = subtotal + tax + shipping
//   at 14%: qty100 tax 2322.32, total 19060.32; qty250 tax 5765.76,
//     total 47299.76
//   at 25%: qty100 tax 4147, total 20885; qty250 tax 10296, total 51830

const TEST_RATE_PERCENT = 14;
const CHANGED_RATE_PERCENT = 25;
const SUBTOTAL_100 = 16588;
const SUBTOTAL_250 = 41184;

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

beforeEach(() => {
  db.taxSettingRow = {
    enabled: true,
    ratePercent: TEST_RATE_PERCENT,
    taxShipping: false,
  };
  clearTaxSettingCache();
});

describe('pricing calculate tax rate (T182b)', () => {
  it('ignores a caller-supplied taxRate of 0 and applies the server rate', async () => {
    const data = await calculate({ ...CALC_BODY, taxRate: 0 });
    expect(data.breakdown.taxRate).toBe(0.14);
    expect(data.breakdown.tax).toBe(2322.32); // 16588 x 0.14
    expect(data.breakdown.total).toBe(19060.32);
  });

  it('ignores a caller-supplied taxRate of 0.99 and applies the server rate', async () => {
    const data = await calculate({ ...CALC_BODY, taxRate: 0.99 });
    expect(data.breakdown.taxRate).toBe(0.14);
    expect(data.breakdown.tax).toBe(2322.32);
    expect(data.breakdown.total).toBe(19060.32);
  });

  it('produces the identical result with and without a caller taxRate', async () => {
    const without = await calculate({ ...CALC_BODY });
    const withRate = await calculate({ ...CALC_BODY, taxRate: 0 });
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
    const data = await calculate({ ...CALC_BODY, taxRate: 0 });
    expect(data.breakdown.taxRate).toBe(0.25);
    expect(data.breakdown.tax).toBe(4147); // 16588 x 0.25
    expect(data.breakdown.total).toBe(20885);
  });

  it('keeps the rate-independent chain unchanged (fixture arithmetic)', async () => {
    // This leg pins the fixture arithmetic at the pure engine layer
    // (calculations.calculatePrice), the only layer that still returns
    // the full internal chain in this tree: the service method already
    // projects to its public breakdown, and the route is further trimmed
    // to the simple-quote key set (pinned in
    // pricing-simple-quote-trim-t182b.test.ts).
    const breakdown = engineCalculatePrice(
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
    expect(breakdown.surfaceArea).toBe(2200);
    expect(breakdown.materialCost).toBe(11000);
    expect(breakdown.conversionCost).toBe(1760);
    expect(breakdown.marginAmount).toBe(3828);
    expect(breakdown.subtotal).toBe(SUBTOTAL_100);
    expect(breakdown.shippingEstimate).toBe(150);
  });
});

describe('pricing quantities tax rate (T182b)', () => {
  it('ignores a caller-supplied taxRate of 0 in every row', async () => {
    const rows = await quantities({ ...QTY_BODY, taxRate: 0 }, '100,250');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ quantity: 100, total: 19060.32 });
    // qty250: 41184 + 41184 x 0.14 + 350 = 47299.76
    expect(rows[1]).toMatchObject({ quantity: 250, total: 47299.76 });
    expect(rows[1].total).toBe(
      SUBTOTAL_250 + Math.round(SUBTOTAL_250 * 0.14 * 100) / 100 + 350,
    );
  });

  it('ignores a caller-supplied taxRate of 0.99 in every row', async () => {
    const rows = await quantities({ ...QTY_BODY, taxRate: 0.99 }, '100,250');
    expect(rows[0]).toMatchObject({ quantity: 100, total: 19060.32 });
    expect(rows[1]).toMatchObject({ quantity: 250, total: 47299.76 });
  });

  it('produces identical rows with and without a caller taxRate', async () => {
    const without = await quantities({ ...QTY_BODY }, '100,250');
    const withRate = await quantities({ ...QTY_BODY, taxRate: 0 }, '100,250');
    expect(withRate).toEqual(without);
  });

  it('follows the server-side setting when the rate changes', async () => {
    db.taxSettingRow = {
      enabled: true,
      ratePercent: CHANGED_RATE_PERCENT,
      taxShipping: false,
    };
    clearTaxSettingCache();
    const rows = await quantities({ ...QTY_BODY, taxRate: 0 }, '100,250');
    expect(rows[0]).toMatchObject({ quantity: 100, total: 20885 });
    // qty250: 41184 + 41184 x 0.25 + 350 = 51830
    expect(rows[1]).toMatchObject({ quantity: 250, total: 51830 });
  });
});
