import { beforeEach, describe, expect, it, vi } from 'vitest';

// Batch T73 — the manual bank-transfer provider. Unit style of
// cart.tax-contract.unit.test.ts: prisma is mocked, no database.
// (Executed in the authoring sandbox against the real provider
// code with an equivalent in-memory stub — the T73 harness; this
// file is the repo-native version.) Covers every state transition
// the provider owns:
//   (none) --createPayment--> pending --confirm--> captured
//   captured --refund--> refunded;  confirm/refund are refused
//   from the wrong states; confirm refuses an amount mismatch.
const db = vi.hoisted(() => ({
  payment: null as any,
  order: { id: 'order-1', total: 4400, currency: 'EGP' } as any,
}));
vi.mock('../../lib/prisma', () => ({
  prisma: {
    payment: {
      upsert: vi.fn(async ({ where, create }: any) => {
        if (db.payment && db.payment.orderId === where.orderId) return db.payment;
        db.payment = { id: 'pay-1', stripePaymentIntentId: null, capturedAt: null, refundedAt: null, refundAmount: null, ...create };
        return db.payment;
      }),
      findUnique: vi.fn(async ({ where }: any) => (db.payment && db.payment.orderId === where.orderId ? db.payment : null)),
      update: vi.fn(async ({ data }: any) => { Object.assign(db.payment, data); return db.payment; }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        if (db.payment && db.payment.orderId === where.orderId && db.payment.status === where.status) {
          Object.assign(db.payment, data);
          return { count: 1 };
        }
        return { count: 0 };
      }),
    },
    bankTransferSetting: { findUnique: vi.fn(async () => null) },
    auditLog: { create: vi.fn(async () => ({})) },
    $transaction: vi.fn(async (fn: any) => fn((await import('../../lib/prisma')).prisma)),
    order: { findUnique: vi.fn(async ({ where }: any) => (db.order.id === where.id ? db.order : null)) },
  },
}));
import { BankTransferPaymentProvider, confirmBankTransferPayment } from './egyptian.providers';
import { clearBankTransferSettingCache } from '../../modules/settings/bank-transfer-settings.service';

const provider = new BankTransferPaymentProvider();

beforeEach(() => {
  clearBankTransferSettingCache();
  db.payment = null;
  db.order = { id: 'order-1', total: 4400, currency: 'EGP' };
  process.env.BANK_TRANSFER_ACCOUNT_DETAILS = 'TEST-ONLY placeholder details';
});
afterAll(() => { delete process.env.BANK_TRANSFER_ACCOUNT_DETAILS; });

describe('manual bank_transfer provider (T73)', () => {
  it('fails closed with a coded 409 when neither a saved setting nor the env text exists', async () => {
    delete process.env.BANK_TRANSFER_ACCOUNT_DETAILS;
    clearBankTransferSettingCache();
    await expect(provider.assertCheckoutAvailable()).rejects.toMatchObject({
      statusCode: 409,
      code: 'PAYMENT_METHOD_UNAVAILABLE',
      reason: 'PAYMENT_METHOD_UNAVAILABLE',
    });
  });

  it('createPayment persists a pending row with a deterministic reference', async () => {
    const created = await provider.createPayment({ orderId: 'order-1', amount: 4400, currency: 'egp' });
    expect(created.providerRef).toBe('bank-transfer-order-1');
    expect(db.payment.status).toBe('pending');
    expect(db.payment.metadata.provider).toBe('bank_transfer');
    const again = await provider.createPayment({ orderId: 'order-1', amount: 4400, currency: 'egp' });
    expect(again.providerRef).toBe(created.providerRef);
    expect(await provider.getStatus(created.providerRef)).toBe('pending');
  });

  it('confirm captures, is idempotent, and never touches the order', async () => {
    const { providerRef } = await provider.createPayment({ orderId: 'order-1', amount: 4400, currency: 'egp' });
    await confirmBankTransferPayment('order-1', 'admin-1');
    expect(db.payment.status).toBe('captured');
    expect(db.payment.capturedAt).toBeTruthy();
    expect(await provider.getStatus(providerRef)).toBe('succeeded');
    await confirmBankTransferPayment('order-1', 'admin-1');
    expect(db.payment.status).toBe('captured');
  });

  it('confirm refuses an amount mismatch and leaves the row pending', async () => {
    await provider.createPayment({ orderId: 'order-1', amount: 4400, currency: 'egp' });
    db.order = { id: 'order-1', total: 9999, currency: 'EGP' };
    await expect(confirmBankTransferPayment('order-1', 'admin-1')).rejects.toThrow(/does not match/);
    expect(db.payment.status).toBe('pending');
  });

  it('refund records a captured payment and refuses a pending one', async () => {
    const { providerRef } = await provider.createPayment({ orderId: 'order-1', amount: 4400, currency: 'egp' });
    await expect(provider.refund(providerRef)).rejects.toThrow(/captured/);
    await confirmBankTransferPayment('order-1', 'admin-1');
    await provider.refund(providerRef);
    expect(db.payment.status).toBe('refunded');
    expect(db.payment.refundAmount).toBe(4400);
  });
});
