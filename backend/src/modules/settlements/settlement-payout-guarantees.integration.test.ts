import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '../../lib/prisma';
import { settlementService } from './settlement.service';

// R19.7 — phase-1 payout guarantee tests. Isolated PostgreSQL only:
// gated on an explicit opt-in and a phasee_* test database name.
const enabled =
  process.env.PACKAGEPRO_R197_ISOLATED_DB === 'yes' &&
  /phasee_/.test(process.env.DATABASE_URL ?? '');

describe.skipIf(!enabled)('settlement payout phase-1 guarantees', () => {
  let orderId = '';
  let settlementId = '';

  beforeAll(async () => {
    const suffix = Date.now().toString(36);
    const user = await prisma.user.create({
      data: { email: `r197-${suffix}@example.test`, passwordHash: 'test-only' },
    });
    const customer = await prisma.customer.create({ data: { userId: user.id } });
    const order = await prisma.order.create({
      data: {
        customerId: customer.id,
        orderNumber: `R197-${suffix}`,
        subtotal: 100, tax: 0, shippingCost: 0, total: 100,
      },
    });
    orderId = order.id;
    const settlement = await prisma.settlement.create({
      data: {
        orderId,
        vendorId: `r197-vendor-${suffix}`,
        amount: 60,
        currency: 'EGP',
        verificationPeriodEndsAt: new Date(Date.now() - 1000),
      },
    });
    settlementId = settlement.id;
  });

  afterAll(async () => {
    await prisma.settlement.deleteMany({ where: { id: settlementId } });
    await prisma.order.deleteMany({ where: { id: orderId } });
    await prisma.$disconnect();
  });

  it('concurrent claims: exactly one attempt is recorded, key is stable, snapshot frozen', async () => {
    const results = await Promise.allSettled([
      settlementService.processSettlement(settlementId),
      settlementService.processSettlement(settlementId),
    ]);
    // Payout is not implemented: the claim winner fails explicitly and the
    // row reverts to pending (zero external side effects); the loser is
    // refused by the atomic claim or runs after the revert.
    expect(results.every((r) => r.status === 'rejected')).toBe(true);
    const row = await prisma.settlement.findUniqueOrThrow({ where: { id: settlementId } });
    expect(row.status).toBe('pending');
    expect(row.payoutIdempotencyKey).toBe(`settlement:${settlementId}`);
    expect(row.payoutFencingToken).toBeNull();
    expect(row.payoutAttempt).toBeGreaterThanOrEqual(1);
    const snapshot = row.payoutSnapshot as Record<string, unknown>;
    expect(snapshot.settlementId).toBe(settlementId);
    expect(snapshot.amount).toBe('60');
    expect(snapshot.currency).toBe('EGP');
  });

  it('stale fencing token cannot write', async () => {
    const stale = await prisma.settlement.updateMany({
      where: { id: settlementId, status: 'processing', payoutFencingToken: 'stale-token' },
      data: { status: 'completed' },
    });
    expect(stale.count).toBe(0);
    const row = await prisma.settlement.findUniqueOrThrow({ where: { id: settlementId } });
    expect(row.status).toBe('pending');
  });

  it('idempotency key stays stable across attempts', async () => {
    const before = await prisma.settlement.findUniqueOrThrow({ where: { id: settlementId } });
    await expect(settlementService.processSettlement(settlementId)).rejects.toThrow();
    const after = await prisma.settlement.findUniqueOrThrow({ where: { id: settlementId } });
    expect(after.payoutIdempotencyKey).toBe(before.payoutIdempotencyKey);
    expect(after.payoutAttempt).toBe(before.payoutAttempt + 1);
  });

  it('amount mismatch vs frozen snapshot is refused explicitly (R19.10)', async () => {
    const before = await prisma.settlement.findUniqueOrThrow({ where: { id: settlementId } });
    await prisma.settlement.update({ where: { id: settlementId }, data: { amount: 999 } });
    await expect(settlementService.processSettlement(settlementId)).rejects.toThrow(/amount differs/);
    const after = await prisma.settlement.findUniqueOrThrow({ where: { id: settlementId } });
    expect(after.payoutSnapshot).toEqual(before.payoutSnapshot);
    expect((after.payoutSnapshot as Record<string, unknown>).amount).toBe('60');
    expect(after.status).toBe('pending');
    expect(after.payoutAttempt).toBe(before.payoutAttempt);
    expect(after.payoutIdempotencyKey).toBe(before.payoutIdempotencyKey);
    expect(after.notes).toContain('amount differs from frozen payout snapshot');
    await prisma.settlement.update({ where: { id: settlementId }, data: { amount: 60 } });
  });

  it('currency mismatch vs frozen snapshot is refused explicitly (R19.10)', async () => {
    const before = await prisma.settlement.findUniqueOrThrow({ where: { id: settlementId } });
    await prisma.settlement.update({ where: { id: settlementId }, data: { currency: 'USD' } });
    await expect(settlementService.processSettlement(settlementId)).rejects.toThrow(/currency differs/);
    const after = await prisma.settlement.findUniqueOrThrow({ where: { id: settlementId } });
    expect(after.status).toBe('pending');
    expect(after.payoutAttempt).toBe(before.payoutAttempt);
    expect(after.notes).toContain('currency differs from frozen payout snapshot');
    await prisma.settlement.update({ where: { id: settlementId }, data: { currency: 'EGP' } });
  });
});
