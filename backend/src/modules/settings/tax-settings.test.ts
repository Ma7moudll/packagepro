import { beforeEach, describe, expect, it, vi } from 'vitest';

// Batch T81 — the admin VAT setting. Mocked-prisma unit style.
// The TEST rate below is a fixture, not a business value: the
// rate is set from the admin page and never hardcoded.
const TEST_RATE_PERCENT = 10;

const auditCalls = vi.hoisted(() => [] as any[]);
vi.mock('../auth/services/audit-log.service', () => ({
  auditLogService: {
    log: vi.fn(async (...args: any[]) => {
      auditCalls.push(args);
      return 'audit-1';
    }),
  },
}));
const db = vi.hoisted(() => ({ row: null as any, findError: null as any }));
vi.mock('../../lib/prisma', () => {
  const tx = {
    taxSetting: {
      findUnique: vi.fn(async () => {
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
  clearTaxSettingCache,
  getEffectiveTaxRate,
  getTaxSetting,
  getTaxShippingApplies,
  updateTaxSetting,
  validateTaxSettingInput,
} from './tax-settings.service';

beforeEach(() => {
  db.row = null;
  db.findError = null;
  auditCalls.length = 0;
  clearTaxSettingCache();
  delete process.env.DEFAULT_TAX_RATE;
});

describe('the read path (T81)', () => {
  it('with no saved setting, the effective rate is the env default (0 when unset)', async () => {
    expect((await getTaxSetting()).source).toBe('env-default');
    expect(await getEffectiveTaxRate()).toBe(0);
  });

  it('a saved, enabled setting governs: rate = ratePercent / 100', async () => {
    await updateTaxSetting('admin-1', { enabled: true, ratePercent: TEST_RATE_PERCENT });
    clearTaxSettingCache();
    expect(await getEffectiveTaxRate()).toBe(TEST_RATE_PERCENT / 100);
  });

  it('a saved, disabled setting means 0 — even if the env names a rate', async () => {
    process.env.DEFAULT_TAX_RATE = '0.2';
    await updateTaxSetting('admin-1', { enabled: false, ratePercent: TEST_RATE_PERCENT });
    clearTaxSettingCache();
    expect(await getEffectiveTaxRate()).toBe(0);
  });
});

describe('validation (T81)', () => {
  it.each([
    [{ enabled: true, ratePercent: -1 }, /between 0 and 100/],
    [{ enabled: true, ratePercent: 101 }, /between 0 and 100/],
    [{ enabled: true, ratePercent: Number.NaN }, /must be a number/],
    [{ enabled: true, ratePercent: '14' }, /must be a number/],
    [{ enabled: true, ratePercent: 14.255 }, /at most 2 decimal places/],
    [{ enabled: 'yes', ratePercent: 10 }, /enabled must be a boolean/],
  ])('refuses %j', (input: any, message: any) => {
    expect(() => validateTaxSettingInput(input)).toThrow(message);
  });

  it('accepts the boundaries 0 and 100 and a 2-decimal rate', () => {
    expect(validateTaxSettingInput({ enabled: true, ratePercent: 0 })).toEqual({ enabled: true, ratePercent: 0 });
    expect(validateTaxSettingInput({ enabled: false, ratePercent: 100 })).toEqual({ enabled: false, ratePercent: 100 });
    expect(validateTaxSettingInput({ enabled: true, ratePercent: 14.25 })).toEqual({ enabled: true, ratePercent: 14.25 });
  });
});

describe('audit (T81)', () => {
  it('every change writes TAX_SETTING_CHANGED with old and new values', async () => {
    await updateTaxSetting('admin-1', { enabled: true, ratePercent: TEST_RATE_PERCENT });
    expect(auditCalls).toHaveLength(1);
    const [userId, action, resource, details] = auditCalls[0];
    expect(userId).toBe('admin-1');
    expect(action).toBe('TAX_SETTING_CHANGED');
    expect(resource).toBe('tax-setting:singleton');
    // Batch T99: the audited payload also carries the shipping
    // switch (false here — it was not in the input and no row
    // existed). The T81 expectation is extended, not weakened:
    // the switch is now part of what a change records.
    expect(details.new).toEqual({ enabled: true, ratePercent: TEST_RATE_PERCENT, taxShipping: false });
    expect(details.old.source).toBe('env-default');
  });
});

describe('deploy order safety (T81)', () => {
  it('a missing tax_settings table (P2021) falls back to the env rate instead of failing reads', async () => {
    db.findError = Object.assign(new Error('The table `public.tax_settings` does not exist'), { code: 'P2021' });
    process.env.DEFAULT_TAX_RATE = '0.05';
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect((await getTaxSetting()).source).toBe('env-default');
    expect(await getEffectiveTaxRate()).toBe(0.05);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('a missing taxShipping column (P2022, code before the T99 migration) also falls back', async () => {
    db.findError = Object.assign(new Error('The column `tax_settings.taxShipping` does not exist'), { code: 'P2022' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const view = await getTaxSetting();
    expect(view).toMatchObject({ source: 'env-default', taxShipping: false });
    warn.mockRestore();
  });

  it('any other database error still propagates', async () => {
    db.findError = Object.assign(new Error('connection lost'), { code: 'P1001' });
    await expect(getTaxSetting()).rejects.toThrow(/connection lost/);
  });
});

describe('the shipping VAT switch (T99)', () => {
  it('with no saved setting, the switch is off and never applies', async () => {
    expect((await getTaxSetting()).taxShipping).toBe(false);
    expect(await getTaxShippingApplies()).toBe(false);
  });

  it('a saved row with the column unset (pre-T99 row) reads as off', async () => {
    db.row = { enabled: true, ratePercent: TEST_RATE_PERCENT };
    expect((await getTaxSetting()).taxShipping).toBe(false);
    expect(await getTaxShippingApplies()).toBe(false);
  });

  it('saving the switch on makes it apply; the rate path is untouched', async () => {
    await updateTaxSetting('admin-1', { enabled: true, ratePercent: TEST_RATE_PERCENT, taxShipping: true });
    clearTaxSettingCache();
    expect((await getTaxSetting()).taxShipping).toBe(true);
    expect(await getTaxShippingApplies()).toBe(true);
    expect(await getEffectiveTaxRate()).toBe(TEST_RATE_PERCENT / 100);
  });

  it('omitting the switch on a later save preserves the saved value', async () => {
    await updateTaxSetting('admin-1', { enabled: true, ratePercent: TEST_RATE_PERCENT, taxShipping: true });
    await updateTaxSetting('admin-1', { enabled: true, ratePercent: 12 });
    clearTaxSettingCache();
    expect((await getTaxSetting()).taxShipping).toBe(true);
  });

  it('a non-boolean switch value is refused', () => {
    expect(() => validateTaxSettingInput({ enabled: true, ratePercent: 10, taxShipping: 'yes' as any })).toThrow(/taxShipping must be a boolean/);
  });

  it('the audit payload carries the switch in old and new values', async () => {
    await updateTaxSetting('admin-1', { enabled: true, ratePercent: TEST_RATE_PERCENT, taxShipping: true });
    const [, , , details] = auditCalls[0];
    expect(details.old.taxShipping).toBe(false);
    expect(details.new.taxShipping).toBe(true);
  });
});
