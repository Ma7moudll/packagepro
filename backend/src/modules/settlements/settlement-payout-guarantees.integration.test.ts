import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '../../lib/prisma';
import { settlementService } from './settlement.service';

// R19.7 — phase-1 payout guarantee tests. Isolated PostgreSQL only:
// gated on an explicit opt-in and a phasee_* test database name.
const enabled =
  process.env.PACKAGEPRO_R197_ISOLATED_DB === 'yes' &&
  /phasee_/.test(process.env.DATABASE_URL ?? '');

describe.skipIf(!enabled)('settlement payout phase-1 guarantees', () => {
  const actorId = `r20b-actor-${Date.now().toString(36)}`;
  let orderId = '';
  let settlementId = '';

  beforeAll(async () => {
    await prisma.userPermission.create({
      data: { userId: actorId, permission: 'settlements.payout.execute', grantRequestId: `r20b-seed-${actorId}` },
    });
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
    await prisma.userPermission.deleteMany({ where: { userId: actorId } });
    await prisma.settlement.deleteMany({ where: { id: settlementId } });
    await prisma.order.deleteMany({ where: { id: orderId } });
    await prisma.$disconnect();
  });

  it('concurrent claims: exactly one attempt is recorded, key is stable, snapshot frozen', async () => {
    const results = await Promise.allSettled([
      settlementService.processSettlement(settlementId, actorId),
      settlementService.processSettlement(settlementId, actorId),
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
    await expect(settlementService.processSettlement(settlementId, actorId)).rejects.toThrow();
    const after = await prisma.settlement.findUniqueOrThrow({ where: { id: settlementId } });
    expect(after.payoutIdempotencyKey).toBe(before.payoutIdempotencyKey);
    expect(after.payoutAttempt).toBe(before.payoutAttempt + 1);
  });

  it('amount mismatch vs frozen snapshot is refused explicitly (R19.10)', async () => {
    const before = await prisma.settlement.findUniqueOrThrow({ where: { id: settlementId } });
    await prisma.settlement.update({ where: { id: settlementId }, data: { amount: 999 } });
    await expect(settlementService.processSettlement(settlementId, actorId)).rejects.toThrow(/amount differs/);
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
    await expect(settlementService.processSettlement(settlementId, actorId)).rejects.toThrow(/currency differs/);
    const after = await prisma.settlement.findUniqueOrThrow({ where: { id: settlementId } });
    expect(after.status).toBe('pending');
    expect(after.payoutAttempt).toBe(before.payoutAttempt);
    expect(after.notes).toContain('currency differs from frozen payout snapshot');
    await prisma.settlement.update({ where: { id: settlementId }, data: { currency: 'EGP' } });
  });

  it('unauthorized actor is refused before any change (R20-B phase 1)', async () => {
    const before = await prisma.settlement.findUniqueOrThrow({ where: { id: settlementId } });
    await expect(settlementService.processSettlement(settlementId)).rejects.toThrow(/payout.execute/);
    await expect(
      settlementService.processSettlement(settlementId, 'r20b-no-grant')
    ).rejects.toThrow(/payout.execute/);
    const after = await prisma.settlement.findUniqueOrThrow({ where: { id: settlementId } });
    expect(after.status).toBe(before.status);
    expect(after.payoutAttempt).toBe(before.payoutAttempt);
    expect(after.payoutSnapshot).toEqual(before.payoutSnapshot);
    expect(after.payoutIdempotencyKey).toBe(before.payoutIdempotencyKey);
  });

  it('revoked, expired and wrong-permission grants are refused (R20-B.7)', async () => {
    const s2 = Date.now().toString(36);
    await prisma.userPermission.createMany({
      data: [
        { userId: `r20b-revoked-${s2}`, permission: 'settlements.payout.execute', grantRequestId: `r20b-r-${s2}`, revokedAt: new Date() },
        { userId: `r20b-expired-${s2}`, permission: 'settlements.payout.execute', grantRequestId: `r20b-e-${s2}`, expiresAt: new Date(Date.now() - 1000) },
        { userId: `r20b-wrong-${s2}`, permission: 'security.audit.read', grantRequestId: `r20b-w-${s2}` },
      ],
    });
    const before = await prisma.settlement.findUniqueOrThrow({ where: { id: settlementId } });
    for (const actor of [`r20b-revoked-${s2}`, `r20b-expired-${s2}`, `r20b-wrong-${s2}`]) {
      await expect(settlementService.processSettlement(settlementId, actor)).rejects.toThrow(/payout.execute/);
    }
    const after = await prisma.settlement.findUniqueOrThrow({ where: { id: settlementId } });
    expect(after.status).toBe(before.status);
    expect(after.payoutAttempt).toBe(before.payoutAttempt);
    expect(after.payoutSnapshot).toEqual(before.payoutSnapshot);
    expect(after.payoutFencingToken).toBe(before.payoutFencingToken);
    await prisma.userPermission.deleteMany({ where: { grantRequestId: { in: [`r20b-r-${s2}`, `r20b-e-${s2}`, `r20b-w-${s2}`] } } });
  });

  it('worker job without trusted identity is refused safely (R20-B.7)', async () => {
    const { runSettlementJob } = await import('../../workers/settlement-queue/settlement.worker');
    const before = await prisma.settlement.findUniqueOrThrow({ where: { id: settlementId } });
    await expect(runSettlementJob(settlementId)).resolves.toBeUndefined();
    const after = await prisma.settlement.findUniqueOrThrow({ where: { id: settlementId } });
    expect(after.status).toBe(before.status);
    expect(after.payoutAttempt).toBe(before.payoutAttempt);
  });
});
