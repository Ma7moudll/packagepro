import { describe, it, expect, afterAll } from 'vitest';
import { prisma } from '../../lib/prisma';
import {
  clearBankTransferSettingCache,
  getBankTransferSetting,
  updateBankTransferDetails,
} from './bank-transfer-settings.service';
import { BankTransferPaymentProvider } from '../../integrations/payments/egyptian.providers';

// Real-Postgres checks added at integration (T98's own tests are stubbed):
// the migration creates the table and audit enum value, a saved text wins over
// the env text and is what a new payment carries, an empty setting with no env
// blocks the provider with a coded 409, each save writes an audit row, and a
// missing table (code before migration) falls back to the env text.
describe('bank transfer details on a real database', () => {
  const tag = `t98-${Date.now()}`;
  let userId = '';
  let orderId = '';
  afterAll(async () => {
    delete process.env.BANK_TRANSFER_ACCOUNT_DETAILS;
    await prisma.bankTransferSetting.deleteMany({});
    if (orderId) await prisma.order.deleteMany({ where: { id: orderId } });
    if (userId) {
      await prisma.auditLog.deleteMany({ where: { userId } });
      await prisma.user.deleteMany({ where: { email: { startsWith: tag } } });
    }
  });

  it('empty setting and no env: unavailable with a coded 409', async () => {
    delete process.env.BANK_TRANSFER_ACCOUNT_DETAILS;
    await prisma.bankTransferSetting.deleteMany({});
    clearBankTransferSettingCache();
    expect((await getBankTransferSetting()).source).toBe('none');
    await expect(new BankTransferPaymentProvider().assertCheckoutAvailable()).rejects.toMatchObject({
      statusCode: 409,
      code: 'PAYMENT_METHOD_UNAVAILABLE',
      reason: 'PAYMENT_METHOD_UNAVAILABLE',
    });
  });

  it('env text is the fallback; a saved text wins, is audited, and is what a new payment carries', async () => {
    const admin = await prisma.user.create({ data: { email: `${tag}-a@example.test`, passwordHash: 'x', role: 'ADMIN' } });
    userId = admin.id;
    const cust = await prisma.user.create({ data: { email: `${tag}-c@example.test`, passwordHash: 'x', role: 'CUSTOMER' } });
    const customer = await prisma.customer.create({ data: { userId: cust.id } });
    const order = await prisma.order.create({
      data: {
        customerId: customer.id, orderNumber: `${tag}-o`, subtotal: 100, tax: 0, shippingCost: 0, total: 100,
        shippingAddress: { line1: 'x' }, shippingName: 'T', shippingPhone: '0',
      },
    });
    orderId = order.id;

    process.env.BANK_TRANSFER_ACCOUNT_DETAILS = 'ENV-TEXT';
    clearBankTransferSettingCache();
    expect(await getBankTransferSetting()).toMatchObject({ source: 'env', effectiveDetails: 'ENV-TEXT', savedDetails: null });

    const saved = await updateBankTransferDetails(admin.id, { details: '  TEST-ONLY saved details  ' });
    expect(saved).toMatchObject({ source: 'setting', effectiveDetails: 'TEST-ONLY saved details' });
    const audits = await prisma.auditLog.findMany({ where: { userId: admin.id, action: 'BANK_TRANSFER_DETAILS_CHANGED' } });
    expect(audits).toHaveLength(1);

    await new BankTransferPaymentProvider().createPayment({ orderId, amount: 100, currency: 'egp' });
    const payment = await prisma.payment.findUnique({ where: { orderId } });
    expect((payment?.metadata as any).instructions).toBe('TEST-ONLY saved details');

    // clearing the saved text returns to the env text
    await updateBankTransferDetails(admin.id, { details: '' });
    expect((await getBankTransferSetting()).source).toBe('env');
    expect(await prisma.auditLog.count({ where: { userId: admin.id, action: 'BANK_TRANSFER_DETAILS_CHANGED' } })).toBe(2);
  });

  it('a missing table (code before the migration) falls back to the env text', async () => {
    process.env.BANK_TRANSFER_ACCOUNT_DETAILS = 'ENV-TEXT';
    await prisma.$executeRawUnsafe('ALTER TABLE "bank_transfer_settings" RENAME TO "bank_transfer_settings_hidden"');
    try {
      clearBankTransferSettingCache();
      expect(await getBankTransferSetting()).toMatchObject({ source: 'env', effectiveDetails: 'ENV-TEXT' });
    } finally {
      await prisma.$executeRawUnsafe('ALTER TABLE "bank_transfer_settings_hidden" RENAME TO "bank_transfer_settings"');
      clearBankTransferSettingCache();
    }
  });

  it('a failed audit insert rolls the saved text back', async () => {
    clearBankTransferSettingCache();
    await prisma.bankTransferSetting.deleteMany({});
    await prisma.bankTransferSetting.create({ data: { id: 'singleton', details: 'KEEP-ME' } });
    clearBankTransferSettingCache();
    // A non-existent actor makes the audit row violate its user foreign key.
    await expect(updateBankTransferDetails('no-such-user', { details: 'SHOULD-NOT-SAVE' })).rejects.toBeTruthy();
    const row = await prisma.bankTransferSetting.findUnique({ where: { id: 'singleton' } });
    expect(row?.details).toBe('KEEP-ME');
    expect((await getBankTransferSetting()).savedDetails).toBe('KEEP-ME');
  });
});
