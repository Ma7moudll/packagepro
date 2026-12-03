import { beforeEach, describe, expect, it, vi } from 'vitest';

// Batch T209m — the admin shipping-rate setting. Mocked-prisma
// unit style, mirroring tax-settings.test.ts. The rates in this
// file are fixtures, not business values: until an admin saves
// rows, the read path must return the pre-T209m hardcoded bands
// EXACTLY (55 / 75 / 100 / 150 EGP + divisor 5000 + 5 kg / 10 EGP
// surcharge), and after a save the saved rows are what pricing
// uses. Those fallback numbers appear here because they are the
// base behaviour under test, not as a new source of truth — the
// single definition lives in calculations.ts.
const auditCalls = vi.hoisted(() => [] as any[]);
const db = vi.hoisted(() => ({ row: null as any, findError: null as any, findCount: 0 }));
vi.mock('../../lib/prisma', () => {
  const tx = {
    shippingRateSetting: {
      findUnique: vi.fn(async () => {
        db.findCount += 1;
        if (db.findError) throw db.findError;
        return db.row;
      }),
      upsert: vi.fn(async ({ create, update }: any) => {
        db.row = db.row ? { ...db.row, ...update } : { ...create };
        return db.row;
      }),
    },
    auditLog: {
      create: vi.fn(async ({ data }: any) => {
        auditCalls.push([data.userId, data.action, data.resource, data.details]);
        return { id: 'audit-1' };
      }),
    },
  };
  return { prisma: { ...tx, $transaction: async (fn: any) => fn(tx) } };
});
import {
  clearShippingRateSettingCache,
  getEffectiveShippingRates,
  getShippingRateSetting,
  updateShippingRateSetting,
  validateShippingRateInput,
} from './shipping-rate-settings.service';
import {
  DEFAULT_SHIPPING_RATES,
  estimateShippingCost,
  estimateShippingCostWithRates,
} from '../../services/pricing-engine/calculations';

const FALLBACK_VIEW = {
  bands: [
    { maxWeightKg: 2, priceEgp: 55 },
    { maxWeightKg: 5, priceEgp: 75 },
    { maxWeightKg: 10, priceEgp: 100 },
    { maxWeightKg: null, priceEgp: 150 },
  ],
  dimensionalDivisor: 5000,
  surchargeThresholdKg: 5,
  surchargePerKgEgp: 10,
  source: 'defaults',
};

const SAVED = {
  bands: [
    { maxWeightKg: 1, priceEgp: 40 },
    { maxWeightKg: 3, priceEgp: 60 },
    { maxWeightKg: null, priceEgp: 90 },
  ],
  dimensionalDivisor: 4000,
  surchargeThresholdKg: 4,
  surchargePerKgEgp: 5,
};

beforeEach(() => {
  db.row = null;
  db.findError = null;
  db.findCount = 0;
  auditCalls.length = 0;
  clearShippingRateSettingCache();
});

describe('the fallback (T209m)', () => {
  it('with no saved setting, the view is the built-in defaults, labelled as such', async () => {
    expect(await getShippingRateSetting()).toEqual(FALLBACK_VIEW);
    expect(await getEffectiveShippingRates()).toEqual(DEFAULT_SHIPPING_RATES);
  });

  it('a missing table (P2021) also yields the defaults instead of failing pricing', async () => {
    db.findError = Object.assign(new Error('table missing'), { code: 'P2021' });
    expect(await getShippingRateSetting()).toEqual(FALLBACK_VIEW);
  });

  it('the fallback reproduces the base estimate on a battery of weights and sizes', () => {
    // Expected values hand-computed from the pre-T209m algorithm.
    const dims = { length: 20, width: 15, height: 10, unit: 'cm' as const };
    const cases: Array<[any, number, number | undefined, number]> = [
      [dims, 10, 0.1, 55], // 1 kg total
      [dims, 30, 0.1, 75], // 3 kg
      [dims, 60, 0.1, 110], // 6 kg: 100 band + (6-5)*10 surcharge
      [dims, 200, 0.1, 300], // 20 kg: 150 band + (20-5)*10
      [{ length: 100, width: 100, height: 100, unit: 'cm' }, 1, 0.1, 2005], // dim weight 200 kg
      [{ length: 50, width: 40, height: 30, unit: 'cm' }, 5, 0.5, 145], // dim weight 12 kg governs
      [dims, 20, 0.1, 55], // exactly 2 kg: still the first band
      [dims, 50, 0.1, 75], // exactly 5 kg: band 75, no surcharge (not above 5)
      [dims, 100, 0.1, 150], // exactly 10 kg: band 100 + (10-5)*10
      [{ length: 200, width: 150, height: 100, unit: 'mm' }, 30, 0.1, 75], // mm == case 2 in cm
      [dims, 30, undefined, 75], // default per-unit weight
    ];
    for (const [d, qty, wpu, expected] of cases) {
      expect(estimateShippingCost(d, qty, wpu)).toBe(expected);
      expect(estimateShippingCostWithRates(d, qty, wpu, DEFAULT_SHIPPING_RATES)).toBe(expected);
    }
  });
});

describe('saved rows govern (T209m)', () => {
  it('after a save, the read path returns the saved rows and pricing uses them exactly', async () => {
    await updateShippingRateSetting('admin-1', SAVED);
    clearShippingRateSettingCache();
    const view = await getShippingRateSetting();
    expect(view.source).toBe('setting');
    expect(view.bands).toEqual(SAVED.bands);
    const rates = await getEffectiveShippingRates();
    const dims = { length: 20, width: 15, height: 10, unit: 'cm' as const };
    // Hand-computed from SAVED: bands 1kg->40, 3kg->60, open->90;
    // divisor 4000; surcharge above 4 kg at 5 EGP/kg.
    expect(estimateShippingCostWithRates(dims, 10, 0.1, rates)).toBe(40);
    expect(estimateShippingCostWithRates(dims, 30, 0.1, rates)).toBe(60);
    expect(estimateShippingCostWithRates(dims, 60, 0.1, rates)).toBe(100); // 90 + (6-4)*5
    expect(
      estimateShippingCostWithRates({ length: 100, width: 100, height: 100, unit: 'cm' }, 1, 0.1, rates),
    ).toBe(1270); // 40 + (250-4)*5
  });

  it('the 30s cache: a second read inside the TTL does not re-read the row', async () => {
    await getShippingRateSetting();
    await getShippingRateSetting();
    expect(db.findCount).toBe(1);
  });
});

describe('validation (T209m)', () => {
  it.each([
    [{ bands: [] }, /at least one band/],
    [{ bands: [{ maxWeightKg: null, priceEgp: -1 }] }, /priceEgp/],
    [{ bands: [{ maxWeightKg: null, priceEgp: 10.005 }] }, /at most 2 decimal places/],
    [{ bands: [{ maxWeightKg: 5, priceEgp: 50 }] }, /last band must be open-ended/],
    [
      {
        bands: [
          { maxWeightKg: null, priceEgp: 50 },
          { maxWeightKg: null, priceEgp: 60 },
        ],
      },
      /only the last band may be open-ended/,
    ],
    [
      {
        bands: [
          { maxWeightKg: 5, priceEgp: 50 },
          { maxWeightKg: 5, priceEgp: 60 },
          { maxWeightKg: null, priceEgp: 70 },
        ],
      },
      /strictly ascending/,
    ],
    [{ dimensionalDivisor: 0 }, /dimensionalDivisor/],
    [{ surchargeThresholdKg: -1 }, /surchargeThresholdKg/],
    [{ surchargePerKgEgp: -5 }, /surchargePerKgEgp/],
  ])('refuses %j', (partial: any, message: any) => {
    expect(() => validateShippingRateInput({ ...SAVED, ...partial })).toThrow(message);
  });

  it('a refused save writes nothing and audits nothing', async () => {
    await expect(
      updateShippingRateSetting('admin-1', { ...SAVED, surchargePerKgEgp: -1 }),
    ).rejects.toThrow(/surchargePerKgEgp/);
    expect(db.row).toBeNull();
    expect(auditCalls).toHaveLength(0);
  });
});

describe('audit (T209m)', () => {
  it('every save writes SHIPPING_RATE_SETTING_CHANGED with old and new values', async () => {
    await updateShippingRateSetting('admin-1', SAVED);
    expect(auditCalls).toHaveLength(1);
    const [userId, action, resource, details] = auditCalls[0];
    expect(userId).toBe('admin-1');
    expect(action).toBe('SHIPPING_RATE_SETTING_CHANGED');
    expect(resource).toBe('shipping-rate-setting:singleton');
    expect(details.old.source).toBe('defaults');
    expect(details.new.bands).toEqual(SAVED.bands);
  });
});
