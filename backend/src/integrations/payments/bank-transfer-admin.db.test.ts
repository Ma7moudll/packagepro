import { describe, it, expect } from 'vitest';
import { prisma } from '../../lib/prisma';
import { auditLogService } from '../../modules/auth/services/audit-log.service';
import { AuditAction } from '../../types';
import { confirmBankTransferPayment, listPendingBankTransfers } from './egyptian.providers';

// Real-Postgres check added during adaptation: the unit test mocks
// prisma, which cannot prove the query's shape. This runs the real
// findMany (where/include/select/orderBy) against a migrated database
// and only needs it to be accepted; the filtering rules stay covered
// by bank-transfer-admin.test.ts.
describe('listPendingBankTransfers on a real database', () => {
  it('runs its query against the real schema', async () => {
    const rows = await listPendingBankTransfers();
    expect(Array.isArray(rows)).toBe(true);
    for (const r of rows) {
      expect(r).toHaveProperty('orderId');
      expect(r).toHaveProperty('orderNumber');
    }
  });

  it('the migrated database accepts a PAYMENT_CONFIRMED audit row', async () => {
    const email = `t77-audit-${Date.now()}@example.test`;
    const user = await prisma.user.create({ data: { email, passwordHash: 'x', role: 'ADMIN' } });
    try {
      // auditLogService.log never throws; it returns '' when the insert fails.
      const id = await auditLogService.log(user.id, AuditAction.PAYMENT_CONFIRMED, 'order:t77', { amount: 1 });
      expect(id).not.toBe('');
      const row = await prisma.auditLog.findUnique({ where: { id } });
      expect(row?.action).toBe('PAYMENT_CONFIRMED');
    } finally {
      await prisma.auditLog.deleteMany({ where: { userId: user.id } });
      await prisma.user.delete({ where: { id: user.id } });
    }
  });
});

// Real-Postgres checks for the auditor's findings: the pending list
// filters in the query, and the confirm + audit row are one transaction.
describe('bank-transfer confirm on a real database', () => {
  const tag = `t77-${Date.now()}`;
  const mk = async (suffix: string, userId: string, customerId: string, provider: string) => {
    const order = await prisma.order.create({
      data: {
        customerId,
        orderNumber: `${tag}-${suffix}`,
        subtotal: 100,
        tax: 0,
        shippingCost: 0,
        total: 100,
        shippingAddress: { line1: 'x' },
        shippingName: 'T',
        shippingPhone: '0',
      },
    });
    await prisma.payment.create({
      data: {
        orderId: order.id,
        amount: 100,
        currency: 'EGP',
        status: 'pending',
        metadata: { provider, providerRef: `ref-${suffix}` },
      },
    });
    return order.id;
  };

  it('lists only bank_transfer rows, and confirm + audit commit or roll back together', async () => {
    const admin = await prisma.user.create({ data: { email: `${tag}-a@example.test`, passwordHash: 'x', role: 'ADMIN' } });
    const cust = await prisma.user.create({ data: { email: `${tag}-c@example.test`, passwordHash: 'x', role: 'CUSTOMER' } });
    const customer = await prisma.customer.create({ data: { userId: cust.id } });
    const manualId = await mk('m', admin.id, customer.id, 'bank_transfer');
    const otherId = await mk('o', admin.id, customer.id, 'stripe');
    const rollbackId = await mk('r', admin.id, customer.id, 'bank_transfer');
    try {
      const listed = (await listPendingBankTransfers()).map((r) => r.orderId);
      expect(listed).toContain(manualId);
      expect(listed).toContain(rollbackId);
      expect(listed).not.toContain(otherId);

      // success: captured AND exactly one audit row
      await confirmBankTransferPayment(manualId, admin.id);
      expect((await prisma.payment.findUnique({ where: { orderId: manualId } }))?.status).toBe('captured');
      const rows = await prisma.auditLog.findMany({ where: { resource: `order:${manualId}` } });
      expect(rows).toHaveLength(1);
      expect(rows[0].action).toBe('PAYMENT_CONFIRMED');
      expect(rows[0].userId).toBe(admin.id);
      // a mismatching amount is refused with its specific reason
      await prisma.order.update({ where: { id: rollbackId }, data: { total: 999 } });
      await expect(confirmBankTransferPayment(rollbackId, admin.id)).rejects.toMatchObject({
        statusCode: 409,
        code: 'CONFLICT',
        reason: 'PAYMENT_AMOUNT_MISMATCH',
      });
      await prisma.order.update({ where: { id: rollbackId }, data: { total: 100 } });
      // idempotent re-confirm adds no second row
      await confirmBankTransferPayment(manualId, admin.id);
      expect(await prisma.auditLog.count({ where: { resource: `order:${manualId}` } })).toBe(1);

      // the audit insert fails (no such user): the capture rolls back
      await expect(confirmBankTransferPayment(rollbackId, 'no-such-user')).rejects.toThrow();
      const after = await prisma.payment.findUnique({ where: { orderId: rollbackId } });
      expect(after?.status).toBe('pending');
      expect(after?.capturedAt).toBeNull();
      expect(await prisma.auditLog.count({ where: { resource: `order:${rollbackId}` } })).toBe(0);
    } finally {
      await prisma.auditLog.deleteMany({ where: { userId: admin.id } });
      await prisma.order.deleteMany({ where: { orderNumber: { startsWith: tag } } });
      await prisma.user.deleteMany({ where: { id: { in: [admin.id, cust.id] } } });
    }
  });
});
