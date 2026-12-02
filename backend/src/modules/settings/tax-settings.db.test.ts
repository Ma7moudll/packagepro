import { describe, it, expect, afterAll } from 'vitest';
import { prisma } from '../../lib/prisma';
import {
  getTaxSetting,
  getEffectiveTaxRate,
  updateTaxSetting,
  clearTaxSettingCache,
} from './tax-settings.service';

// Real-Postgres round trip added during adaptation (the T81 unit tests mock
// prisma): the migration creates tax_settings and the audit enum value, and the
// service reads, writes, audits and changes the rate it hands to pricing.
describe('tax setting on a real database', () => {
  const email = `t81-db-${Date.now()}@example.test`;
  let userId = '';
  afterAll(async () => {
    await prisma.taxSetting.deleteMany({});
    if (userId) {
      await prisma.auditLog.deleteMany({ where: { userId } });
      await prisma.user.delete({ where: { id: userId } });
    }
  });

  it('starts with no row, saves a rate, switches off, and audits each change', async () => {
    await prisma.taxSetting.deleteMany({});
    clearTaxSettingCache();
    expect((await getTaxSetting()).source).toBe('env-default');

    userId = (await prisma.user.create({ data: { email, passwordHash: 'x', role: 'ADMIN' } })).id;
    await updateTaxSetting(userId, { enabled: true, ratePercent: 14 });
    expect(await getEffectiveTaxRate()).toBeCloseTo(0.14, 6);

    clearTaxSettingCache(); // force a real read
    expect(await getEffectiveTaxRate()).toBeCloseTo(0.14, 6);

    await updateTaxSetting(userId, { enabled: false, ratePercent: 14 });
    clearTaxSettingCache();
    expect(await getEffectiveTaxRate()).toBe(0);

    const audits = await prisma.auditLog.findMany({ where: { userId, action: 'TAX_SETTING_CHANGED' } });
    expect(audits).toHaveLength(2);
  });
});

// Deploy-order check on a real database: with the tax_settings table absent
// (code deployed before the migration), reads fall back to the env rate. The
// table is renamed for the test and always restored (the rig DB is a scratch DB).
describe('tax setting before its migration is applied', () => {
  it('falls back to the env default when the table does not exist', async () => {
    await prisma.$executeRawUnsafe('ALTER TABLE "tax_settings" RENAME TO "tax_settings_hidden"');
    try {
      clearTaxSettingCache();
      const view = await getTaxSetting();
      expect(view.source).toBe('env-default');
      expect(typeof (await getEffectiveTaxRate())).toBe('number');
    } finally {
      await prisma.$executeRawUnsafe('ALTER TABLE "tax_settings_hidden" RENAME TO "tax_settings"');
      clearTaxSettingCache();
    }
  });
});

// T99 on a real database: the switch persists (default off, kept when a later
// save omits it, audited), and a missing taxShipping column (code before the
// T99 migration, Prisma P2022) falls back to the env default.
describe('shipping VAT switch on a real database', () => {
  const email = `t99-db-${Date.now()}@example.test`;
  let uid = '';
  afterAll(async () => {
    await prisma.taxSetting.deleteMany({});
    if (uid) {
      await prisma.auditLog.deleteMany({ where: { userId: uid } });
      await prisma.user.delete({ where: { id: uid } });
    }
  });

  it('defaults off, persists on, survives a save that omits it, and is audited', async () => {
    const u = await prisma.user.create({ data: { email, passwordHash: 'x', role: 'ADMIN' } });
    uid = u.id;
    await prisma.taxSetting.deleteMany({});
    clearTaxSettingCache();
    expect((await getTaxSetting()).taxShipping).toBe(false);
    await updateTaxSetting(u.id, { enabled: true, ratePercent: 10 });
    expect((await prisma.taxSetting.findUnique({ where: { id: 'singleton' } }))?.taxShipping).toBe(false);
    await updateTaxSetting(u.id, { enabled: true, ratePercent: 10, taxShipping: true });
    await updateTaxSetting(u.id, { enabled: true, ratePercent: 12 });
    clearTaxSettingCache();
    expect((await getTaxSetting()).taxShipping).toBe(true);
    const audits = await prisma.auditLog.findMany({ where: { userId: u.id, action: 'TAX_SETTING_CHANGED' }, orderBy: { createdAt: 'asc' } });
    expect(audits).toHaveLength(3);
    expect((audits[1].details as any).new.taxShipping).toBe(true);
  });

  it('a missing taxShipping column falls back to the env default', async () => {
    await prisma.$executeRawUnsafe('ALTER TABLE "tax_settings" RENAME COLUMN "taxShipping" TO "taxShipping_hidden"');
    try {
      clearTaxSettingCache();
      expect(await getTaxSetting()).toMatchObject({ source: 'env-default', taxShipping: false });
    } finally {
      await prisma.$executeRawUnsafe('ALTER TABLE "tax_settings" RENAME COLUMN "taxShipping_hidden" TO "taxShipping"');
      clearTaxSettingCache();
    }
  });

  it('a failed audit insert rolls the saved setting back', async () => {
    await prisma.taxSetting.deleteMany({});
    await prisma.taxSetting.create({ data: { id: 'singleton', enabled: true, ratePercent: 7, taxShipping: false } });
    clearTaxSettingCache();
    // A non-existent actor makes the audit row violate its user foreign key.
    await expect(updateTaxSetting('no-such-user', { enabled: true, ratePercent: 9, taxShipping: true })).rejects.toBeTruthy();
    const row = await prisma.taxSetting.findUnique({ where: { id: 'singleton' } });
    expect(Number(row?.ratePercent)).toBe(7);
    expect(row?.taxShipping).toBe(false);
    clearTaxSettingCache();
    expect((await getTaxSetting()).ratePercent).toBe(7);
  });
});
