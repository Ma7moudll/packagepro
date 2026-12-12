import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '../../lib/prisma';
import { payoutOperationService } from './payout-operation.service';

// R20-B phases 2-6 pre-provider lifecycle. Isolated PostgreSQL only.
const enabled =
  process.env.PACKAGEPRO_R20B2_ISOLATED_DB === 'yes' &&
  (process.env.DATABASE_URL ?? '').includes('phasee_');

describe.skipIf(!enabled)('payout operation lifecycle (R20-B pre-provider)', () => {
  const s = Date.now().toString(36);
  const registrar = `r20b2-reg-${s}`;
  const approver = `r20b2-app-${s}`;
  const executor = `r20b2-exe-${s}`;
  const reviewer = `r20b2-rev-${s}`;
  const approver2 = `r20b2-ap2-${s}`;
  let settlementId = '';
  let referenceId = '';
  let operationId = '';

  const grant = (userId: string, permission: string) =>
    prisma.userPermission.create({
      data: { userId, permission, grantRequestId: `r20b2-${userId}` },
    });

  beforeAll(async () => {
    await grant(registrar, 'settlements.beneficiary_reference.write');
    await grant(approver, 'settlements.beneficiary_reference.approve');
    await grant(executor, 'settlements.payout.execute');
    await grant(reviewer, 'settlements.reconciliation.review');
    await grant(approver2, 'settlements.reconciliation.review');
    const user = await prisma.user.create({
      data: { email: `r20b2-${s}@example.test`, passwordHash: 'test-only' },
    });
    const customer = await prisma.customer.create({ data: { userId: user.id } });
    const order = await prisma.order.create({
      data: { customerId: customer.id, orderNumber: `R20B2-${s}`, subtotal: 100, tax: 0, shippingCost: 0, total: 100 },
    });
    const settlement = await prisma.settlement.create({
      data: { orderId: order.id, vendorId: `r20b2-vendor-${s}`, amount: 60, currency: 'EGP', verificationPeriodEndsAt: new Date() },
    });
    settlementId = settlement.id;
  });

  afterAll(async () => {
    await prisma.userPermission.deleteMany({
      where: { userId: { in: [registrar, approver, executor, reviewer, approver2] } },
    });
  });

  it('register, self-approval refused, independent approval succeeds', async () => {
    await expect(
      payoutOperationService.registerBeneficiary('r20b2-nobody', settlementId, 'ref-x')
    ).rejects.toThrow(/beneficiary_reference.write/);
    const ref = await payoutOperationService.registerBeneficiary(registrar, settlementId, 'ref-1');
    referenceId = ref.id;
    await grant(registrar, 'settlements.beneficiary_reference.approve').catch(() => undefined);
    await expect(
      payoutOperationService.decideBeneficiary(registrar, referenceId, settlementId, 'approved')
    ).rejects.toThrow();
    const decided = await payoutOperationService.decideBeneficiary(approver, referenceId, settlementId, 'approved');
    expect(decided.status).toBe('approved');
  });

  it('operation creation freezes content; executor separation enforced', async () => {
    await expect(
      payoutOperationService.createOperation(approver, settlementId, referenceId)
    ).rejects.toThrow();
    const op = await payoutOperationService.createOperation(executor, settlementId, referenceId);
    operationId = op.id;
    await expect(
      payoutOperationService.createOperation(executor, settlementId, referenceId)
    ).rejects.toThrow();
  });

  it('attempt+outbox, reservation fencing, sending, unknown, reconciliation', async () => {
    const attempt = await payoutOperationService.createAttempt(executor, operationId);
    const reserved = await payoutOperationService.reserveAttempt(operationId);
    expect(reserved.attemptId).toBe(attempt.attemptId);
    await expect(
      payoutOperationService.markSending(operationId, attempt.attemptId, 'stale-token')
    ).rejects.toThrow();
    await payoutOperationService.markSending(operationId, attempt.attemptId, reserved.fencingToken);
    await payoutOperationService.markUnknown(operationId, attempt.attemptId, reserved.fencingToken);
    await expect(payoutOperationService.createAttempt(executor, operationId)).rejects.toThrow(/unknown/);
    await expect(
      payoutOperationService.reconcile(executor, operationId, 'not_executed', 'evidence')
    ).rejects.toThrow();
    const proposed = await payoutOperationService.reconcile(reviewer, operationId, 'not_executed', 'provider statement shows no debit');
    expect(proposed.status).toBe('unknown');
    await expect(
      payoutOperationService.reconcile(reviewer, operationId, 'not_executed', 'again')
    ).rejects.toThrow(/second approver/);
    const done = await payoutOperationService.reconcile(approver2, operationId, 'not_executed', 'confirmed');
    expect(done.status).toBe('created');
  });

  it('concurrent approvals: exactly one transition wins', async () => {
    const ref = await payoutOperationService.registerBeneficiary(registrar, settlementId, 'ref-2');
    const results = await Promise.allSettled([
      payoutOperationService.decideBeneficiary(approver, ref.id, settlementId, 'approved'),
      payoutOperationService.decideBeneficiary(approver, ref.id, settlementId, 'rejected', 'bad reference'),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });

  it('audit write failure rolls back the sending transition', async () => {
    const attempt = await payoutOperationService.createAttempt(executor, operationId);
    const reserved = await payoutOperationService.reserveAttempt(operationId);
    await prisma.$executeRawUnsafe(
      `CREATE OR REPLACE FUNCTION r20b_test_audit_fail() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'injected audit failure'; END; $$ LANGUAGE plpgsql`
    );
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER r20b_test_audit_fail BEFORE INSERT ON payout_operation_audit FOR EACH ROW EXECUTE FUNCTION r20b_test_audit_fail()`
    );
    try {
      await expect(
        payoutOperationService.markSending(operationId, attempt.attemptId, reserved.fencingToken)
      ).rejects.toThrow();
    } finally {
      await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS r20b_test_audit_fail ON payout_operation_audit`);
      await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS r20b_test_audit_fail()`);
    }
    const rows = await prisma.$queryRawUnsafe<any[]>(
      `SELECT status FROM settlement_payout_attempts WHERE id=$1`, attempt.attemptId
    );
    expect(rows[0].status).toBe('reserved');
    // clean the active attempt for the next test
    await prisma.$executeRawUnsafe(
      `UPDATE settlement_payout_attempts SET status='failed_before_effect' WHERE id=$1`, attempt.attemptId
    );
  });

  it('revocation racing sending yields a consistent outcome', async () => {
    const attempt = await payoutOperationService.createAttempt(executor, operationId);
    const reserved = await payoutOperationService.reserveAttempt(operationId);
    const results = await Promise.allSettled([
      prisma.userPermission.updateMany({
        where: { userId: executor, permission: 'settlements.payout.execute' },
        data: { revokedAt: new Date() },
      }),
      payoutOperationService.markSending(operationId, attempt.attemptId, reserved.fencingToken),
    ]);
    const rows = await prisma.$queryRawUnsafe<any[]>(
      `SELECT status FROM settlement_payout_attempts WHERE id=$1`, attempt.attemptId
    );
    const sendingWon = results[1].status === 'fulfilled';
    // Consistent linearization: sending succeeded only if it passed the
    // atomic check first; otherwise the attempt stays reserved.
    expect(rows[0].status).toBe(sendingWon ? 'sending' : 'reserved');
    await prisma.userPermission.updateMany({
      where: { userId: executor, permission: 'settlements.payout.execute' },
      data: { revokedAt: null },
    });
  });
});
