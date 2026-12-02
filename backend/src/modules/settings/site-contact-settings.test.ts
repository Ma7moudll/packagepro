import { beforeEach, describe, expect, it, vi } from 'vitest';

// Batch T101 — the admin-edited footer contact block.
// Mocked-prisma unit style, mirroring
// bank-transfer-settings.test.ts. The contact values
// below are format fixtures, not real contact data: no
// real phone, email or address exists in this file or
// anywhere in the source (the business enters the real
// values in the admin page).
const TEST_PHONE = '+20 100 000 0000';
const TEST_EMAIL = 'shop@example.com';
const TEST_ADDRESS_EN = '1 Test Street, Cairo';
const TEST_ADDRESS_AR = '١ شارع الاختبار، القاهرة';

const auditCalls = vi.hoisted(() => [] as any[]);
vi.mock('../auth/services/audit-log.service', () => ({
  auditLogService: {
    log: vi.fn(async (...args: any[]) => {
      auditCalls.push(args);
      return 'audit-1';
    }),
  },
}));
const db = vi.hoisted(() => ({ row: null as any }));
vi.mock('../../lib/prisma', () => {
  const tx = {
    siteContactSetting: {
      findUnique: vi.fn(async () => db.row),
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
  clearSiteContactSettingCache,
  getSiteContactSetting,
  updateSiteContactSetting,
  validateSiteContactInput,
} from './site-contact-settings.service';

const EMPTY = { phone: null, email: null, addressEn: null, addressAr: null };

beforeEach(() => {
  db.row = null;
  auditCalls.length = 0;
  clearSiteContactSettingCache();
});

describe('site contact setting (T101)', () => {
  it('with nothing saved, every field is null (the footer placeholder applies)', async () => {
    expect((await getSiteContactSetting()).saved).toEqual(EMPTY);
  });

  it('a save stores the fields and writes one audit row with old and new', async () => {
    const view = await updateSiteContactSetting('admin-1', {
      phone: TEST_PHONE,
      email: TEST_EMAIL,
      addressEn: TEST_ADDRESS_EN,
      addressAr: TEST_ADDRESS_AR,
    });
    expect(view.saved).toEqual({
      phone: TEST_PHONE,
      email: TEST_EMAIL,
      addressEn: TEST_ADDRESS_EN,
      addressAr: TEST_ADDRESS_AR,
    });
    expect(auditCalls).toHaveLength(1);
    expect(auditCalls[0][0]).toBe('admin-1');
    expect(auditCalls[0][1]).toBe('SITE_CONTACT_CHANGED');
    expect(auditCalls[0][3]).toEqual({
      old: EMPTY,
      new: { phone: TEST_PHONE, email: TEST_EMAIL, addressEn: TEST_ADDRESS_EN, addressAr: TEST_ADDRESS_AR },
    });
  });

  it('an omitted field keeps its saved value; an empty field clears to null', async () => {
    await updateSiteContactSetting('admin-1', { phone: TEST_PHONE, email: TEST_EMAIL });
    const view = await updateSiteContactSetting('admin-1', { phone: '' });
    expect(view.saved.phone).toBeNull();
    expect(view.saved.email).toBe(TEST_EMAIL);
  });

  it('invalid formats are refused and nothing is written', async () => {
    for (const input of [
      { email: 'not-an-email' },
      { email: 'a@b' },
      { phone: 'call me' },
      { phone: '12' },
      { phone: 12345 },
      { addressEn: 'x'.repeat(301) },
      { addressAr: 'x'.repeat(301) },
    ]) {
      await expect(updateSiteContactSetting('admin-1', input as any)).rejects.toThrow();
    }
    expect(db.row).toBeNull();
    expect(auditCalls).toHaveLength(0);
  });

  it('validateSiteContactInput trims and treats whitespace-only as clear', () => {
    const next = validateSiteContactInput({ phone: '  ' + TEST_PHONE + ' ', email: '   ' }, EMPTY);
    expect(next.phone).toBe(TEST_PHONE);
    expect(next.email).toBeNull();
  });
});
