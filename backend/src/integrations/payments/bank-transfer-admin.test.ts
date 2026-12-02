import { beforeEach, describe, expect, it, vi } from 'vitest';

// Batch T77 — the admin side of the manual provider: the
// pending list and the confirmation audit. Mocked-prisma unit
// style (as bank-transfer.provider.test.ts); the audit service
// is mocked to record its calls. (Executed in the authoring
// sandbox against the real provider code with equivalent
// in-memory stubs — the T77 harness; this is the repo-native
// version.)
const auditCalls = vi.hoisted(() => [] as any[]);
const db = vi.hoisted(() => ({
  payments: [] as any[],
  order: { id: 'order-1', total: 4400, currency: 'EGP' } as any,
  failAudit: false,
  lastFindManyWhere: null as any,
  lastFindManyTake: null as any,
}));
vi.mock('../../lib/prisma', () => {
  const client: any = {
    payment: {
      findMany: vi.fn(async ({ where, take }: any = {}) => {
        db.lastFindManyWhere = where;
        db.lastFindManyTake = take;
        const marker = where?.metadata?.equals;
        return db.payments.filter(
          (p) =>
            (!where?.status || p.status === where.status) &&
            (!marker || p.metadata?.provider === marker)
        );
      }),
      findUnique: vi.fn(async ({ where }: any) => db.payments.find((p) => p.orderId === where.orderId) ?? null),
      updateMany: vi.fn(async ({ where, data }: any) => {
        const rows = db.payments.filter((p) => p.orderId === where.orderId && p.status === where.status);
        rows.forEach((r) => Object.assign(r, data));
        return { count: rows.length };
      }),
      upsert: vi.fn(async () => ({})),
    },
    auditLog: {
      create: vi.fn(async ({ data }: any) => {
        if (db.failAudit) throw new Error('audit insert failed');
        auditCalls.push(data);
        return { id: 'audit-1' };
      }),
    },
    order: { findUnique: vi.fn(async ({ where }: any) => (db.order.id === where.id ? db.order : null)) },
    // Rolls the in-memory state back when the callback throws, like a real transaction.
    $transaction: vi.fn(async (fn: any) => {
      const snapshot = db.payments.map((p) => ({ ...p }));
      const auditLen = auditCalls.length;
      try {
        return await fn(client);
      } catch (e) {
        db.payments.forEach((p, i) => Object.assign(p, snapshot[i]));
        auditCalls.length = auditLen;
        throw e;
      }
    }),
  };
  return { prisma: client };
});
import { confirmBankTransferPayment, listPendingBankTransfers } from './egyptian.providers';

const manualRow = (over: Record<string, unknown> = {}) => ({
  orderId: 'order-1',
  amount: 4400,
  currency: 'egp',
  status: 'pending',
  capturedAt: null,
  metadata: { provider: 'bank_transfer', providerRef: 'bank-transfer-order-1', instructions: 'TEST-ONLY' },
  createdAt: new Date('2026-11-29T10:00:00Z'),
  order: {
    id: 'order-1',
    orderNumber: 'PP-1001',
    total: 4400,
    customer: { user: { firstName: 'Rig', lastName: 'Customer', email: 'rig@example.test' } },
  },
  ...over,
});

beforeEach(() => {
  auditCalls.length = 0;
  db.failAudit = false;
  db.payments = [manualRow()];
  db.order = { id: 'order-1', total: 4400, currency: 'EGP' };
});

describe('pending transfers list (T77)', () => {
  it('returns only pending MANUAL payments, with the admin fields', async () => {
    db.payments = [
      manualRow(),
      manualRow({ orderId: 'order-2', status: 'captured' }),
      manualRow({ orderId: 'order-3', metadata: null }),
    ];
    const rows = await listPendingBankTransfers();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      orderId: 'order-1',
      orderNumber: 'PP-1001',
      customerName: 'Rig Customer',
      amount: 4400,
      orderTotal: 4400,
      reference: 'bank-transfer-order-1',
    });
  });
});

describe('pending list query shape (T77)', () => {
  it('filters the bank_transfer marker in the query and bounds the result', async () => {
    await listPendingBankTransfers();
    expect(db.lastFindManyWhere).toMatchObject({
      status: 'pending',
      metadata: { path: ['provider'], equals: 'bank_transfer' },
    });
    expect(db.lastFindManyTake).toBe(200);
  });
});

describe('confirmation audit (T77)', () => {
  it('writes one PAYMENT_CONFIRMED row with the order id and amount on the transition', async () => {
    await confirmBankTransferPayment('order-1', 'admin-1');
    expect(auditCalls).toHaveLength(1);
    const { userId, action, resource, details } = auditCalls[0];
    expect(userId).toBe('admin-1');
    expect(action).toBe('PAYMENT_CONFIRMED');
    expect(resource).toBe('order:order-1');
    expect(details).toMatchObject({ amount: 4400, provider: 'bank_transfer' });
  });

  it('a failed audit write rolls the capture back: the payment stays pending and the confirm fails', async () => {
    db.failAudit = true;
    await expect(confirmBankTransferPayment('order-1', 'admin-1')).rejects.toThrow(/audit insert failed/);
    expect(db.payments[0].status).toBe('pending');
    expect(db.payments[0].capturedAt).toBeNull();
    expect(auditCalls).toHaveLength(0);
  });

  it('a refused (mismatch) confirmation is never audited as confirmed', async () => {
    db.order = { id: 'order-1', total: 9999, currency: 'EGP' };
    await expect(confirmBankTransferPayment('order-1', 'admin-1')).rejects.toThrow(/does not match/);
    expect(auditCalls).toHaveLength(0);
    expect(db.payments[0].status).toBe('pending');
  });

  it('a double confirm audits once (the second is an idempotent no-op)', async () => {
    await confirmBankTransferPayment('order-1', 'admin-1');
    await confirmBankTransferPayment('order-1', 'admin-1');
    expect(auditCalls).toHaveLength(1);
    expect(db.payments[0].status).toBe('captured');
  });

  it('refuses a confirmation with no acting admin and changes nothing', async () => {
    await expect(confirmBankTransferPayment('order-1', '')).rejects.toThrow(/admin is required/);
    expect(db.payments[0].status).toBe('pending');
    expect(auditCalls).toHaveLength(0);
  });
});
