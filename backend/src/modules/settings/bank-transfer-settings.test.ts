import { beforeEach, describe, expect, it, vi } from 'vitest';

// Batch T98 — the admin-edited bank-transfer details.
// Mocked-prisma unit style, mirroring tax-settings.test.ts.
// The details text below is a WORDS-ONLY fixture, not an
// account: no account number, IBAN or holder name exists
// in this file or anywhere in the source (the business
// enters the real text in the admin page).
const TEST_DETAILS = 'TEST ONLY — sample transfer instructions, not a real account';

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
    bankTransferSetting: {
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
  clearBankTransferSettingCache,
  getBankTransferSetting,
  getEffectiveBankTransferDetails,
  updateBankTransferDetails,
  validateBankTransferDetailsInput,
} from './bank-transfer-settings.service';

beforeEach(() => {
  db.row = null;
  auditCalls.length = 0;
  clearBankTransferSettingCache();
  delete process.env.BANK_TRANSFER_ACCOUNT_DETAILS;
});

describe('the read path (T98)', () => {
  it('with nothing saved and no env, the effective details are null (the option is blocked)', async () => {
    const view = await getBankTransferSetting();
    expect(view.source).toBe('none');
    expect(view.effectiveDetails).toBeNull();
    expect(await getEffectiveBankTransferDetails()).toBeNull();
  });

  it('with nothing saved, the env text is the fallback', async () => {
    process.env.BANK_TRANSFER_ACCOUNT_DETAILS = TEST_DETAILS;
    const view = await getBankTransferSetting();
    expect(view.source).toBe('env');
    expect(view.effectiveDetails).toBe(TEST_DETAILS);
  });

  it('a saved value beats the env text', async () => {
    process.env.BANK_TRANSFER_ACCOUNT_DETAILS = 'env text';
    db.row = { id: 'singleton', details: TEST_DETAILS, updatedBy: 'admin-1' };
    const view = await getBankTransferSetting();
    expect(view.source).toBe('setting');
    expect(view.effectiveDetails).toBe(TEST_DETAILS);
    expect(view.savedDetails).toBe(TEST_DETAILS);
  });

  it('a saved row with empty details falls back to the env text', async () => {
    process.env.BANK_TRANSFER_ACCOUNT_DETAILS = TEST_DETAILS;
    db.row = { id: 'singleton', details: null, updatedBy: 'admin-1' };
    expect((await getBankTransferSetting()).source).toBe('env');
    expect(await getEffectiveBankTransferDetails()).toBe(TEST_DETAILS);
  });
});

describe('the write path (T98)', () => {
  it('saves, audits old and new, and the saved value becomes effective', async () => {
    process.env.BANK_TRANSFER_ACCOUNT_DETAILS = 'env text';
    const view = await updateBankTransferDetails('admin-1', { details: TEST_DETAILS });
    expect(view.source).toBe('setting');
    expect(await getEffectiveBankTransferDetails()).toBe(TEST_DETAILS);
    expect(auditCalls).toHaveLength(1);
    const [, action, , details] = auditCalls[0];
    expect(action).toBe('BANK_TRANSFER_DETAILS_CHANGED');
    expect(details.old.source).toBe('env');
    expect(details.new.details).toBe(TEST_DETAILS);
  });

  it('saving an empty value clears the saved text back to the env fallback', async () => {
    db.row = { id: 'singleton', details: TEST_DETAILS, updatedBy: 'admin-1' };
    process.env.BANK_TRANSFER_ACCOUNT_DETAILS = 'env text';
    const view = await updateBankTransferDetails('admin-1', { details: '   ' });
    expect(view.savedDetails).toBeNull();
    expect(view.effectiveDetails).toBe('env text');
  });

  it('validation refuses a non-string and an over-long text', () => {
    expect(() => validateBankTransferDetailsInput({ details: 42 })).toThrow(/string/);
    expect(() => validateBankTransferDetailsInput({ details: 'x'.repeat(2001) })).toThrow(/2000/);
    expect(validateBankTransferDetailsInput({ details: `  ${TEST_DETAILS}  ` }).details).toBe(TEST_DETAILS);
    expect(validateBankTransferDetailsInput({ details: '' }).details).toBeNull();
    expect(validateBankTransferDetailsInput({}).details).toBeNull();
  });
});
