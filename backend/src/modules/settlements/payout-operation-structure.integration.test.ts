import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '../../lib/prisma';

// R20-B phase 1: database structure guarantees only. No service path uses
// these tables yet.
const enabled =
  process.env.PACKAGEPRO_R20B1_ISOLATED_DB === 'yes' &&
  (process.env.DATABASE_URL ?? '').includes('phasee_');

describe.skipIf(!enabled)('payout operation structure (R20-B phase 1)', () => {
  const s = Date.now().toString(36);
  const settlementId = `r20b1-settle-${s}`;
  const otherSettlementId = `r20b1-other-${s}`;
  const refId = `r20b1-ref-${s}`;
  const opId = `r20b1-op-${s}`;

  beforeAll(async () => {
    const user = await prisma.user.create({
      data: { email: `r20b1-${s}@example.test`, passwordHash: 'test-only' },
    });
    const customer = await prisma.customer.create({ data: { userId: user.id } });
    for (const [settleId, num] of [[settlementId, 'A'], [otherSettlementId, 'B']] as const) {
      const order = await prisma.order.create({
        data: { customerId: customer.id, orderNumber: `R20B1-${s}-${num}`, subtotal: 100, tax: 0, shippingCost: 0, total: 100 },
      });
      await prisma.settlement.create({
        data: { id: settleId, orderId: order.id, vendorId: `r20b1-vendor-${s}`, amount: 60, currency: 'EGP', verificationPeriodEndsAt: new Date() },
      });
    }
    await prisma.$executeRawUnsafe(
      `INSERT INTO beneficiary_references (id, "settlementId", reference, status, "registeredById", "approvedById", "createdAt", "updatedAt")
       VALUES ($1, $2, 'ref-1', 'approved', 'registrar', 'approver', now(), now())`,
      refId, settlementId
    );
  });

  afterAll(async () => {
    await prisma.$executeRawUnsafe(`DELETE FROM settlement_payout_outbox WHERE "attemptId" LIKE $1`, `r20b1-att-%`);
    await prisma.$executeRawUnsafe(`DELETE FROM settlement_payout_attempts WHERE "operationId" = $1`, opId);
    await prisma.$executeRawUnsafe(`DELETE FROM settlement_payout_operations WHERE id = $1`, opId);
    await prisma.$executeRawUnsafe(`DELETE FROM beneficiary_references WHERE id = $1`, refId);
    await prisma.$executeRawUnsafe(`DELETE FROM settlements WHERE id IN ($1, $2)`, settlementId, otherSettlementId);
  });

  const insertOp = (id: string, settle: string, ref: string, key: string) =>
    prisma.$executeRawUnsafe(
      `INSERT INTO settlement_payout_operations (id, "settlementId", "beneficiaryReferenceId", "initiatingActorId", snapshot, amount, currency, "idempotencyKey", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, 'actor', '{}'::jsonb, 60, 'EGP', $4, now(), now())`,
      id, settle, ref, key
    );

  it('operation requires approved reference of same settlement', async () => {
    await expect(insertOp(`r20b1-bad-${s}`, otherSettlementId, refId, `k-bad-${s}`)).rejects.toThrow();
    await insertOp(opId, settlementId, refId, `k-${s}`);
  });

  it('linked reference cannot change status; frozen fields immutable; operational update allowed', async () => {
    await expect(
      prisma.$executeRawUnsafe(`UPDATE beneficiary_references SET status='rejected' WHERE id=$1`, refId)
    ).rejects.toThrow();
    await expect(
      prisma.$executeRawUnsafe(`UPDATE settlement_payout_operations SET amount=61 WHERE id=$1`, opId)
    ).rejects.toThrow(/frozen/);
    await prisma.$executeRawUnsafe(
      `UPDATE settlement_payout_operations SET status='in_progress', "updatedAt"=now() WHERE id=$1`, opId
    );
  });

  it('one active attempt and one outbox event per attempt', async () => {
    await prisma.$executeRawUnsafe(
      `INSERT INTO settlement_payout_attempts (id, "operationId", "attemptNumber", status, "createdAt", "updatedAt")
       VALUES ($1, $2, 1, 'ready', now(), now())`, `r20b1-att-1-${s}`, opId
    );
    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO settlement_payout_attempts (id, "operationId", "attemptNumber", status, "createdAt", "updatedAt")
         VALUES ($1, $2, 2, 'ready', now(), now())`, `r20b1-att-2-${s}`, opId
      )
    ).rejects.toThrow();
    await prisma.$executeRawUnsafe(
      `INSERT INTO settlement_payout_outbox (id, "attemptId", "createdAt", "updatedAt") VALUES ($1, $2, now(), now())`,
      `r20b1-out-1-${s}`, `r20b1-att-1-${s}`
    );
    await expect(
      prisma.$executeRawUnsafe(
        `INSERT INTO settlement_payout_outbox (id, "attemptId", "createdAt", "updatedAt") VALUES ($1, $2, now(), now())`,
        `r20b1-out-2-${s}`, `r20b1-att-1-${s}`
      )
    ).rejects.toThrow();
  });
});
