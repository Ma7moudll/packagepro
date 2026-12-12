import { randomUUID } from 'crypto';
import { prisma } from '../../lib/prisma';
import { permissionService } from '../permissions/permission.service';
import type { Permission } from '../permissions/permissions';
import { AuthorizationError, ValidationError } from '../../utils/errors';

// R20-B phases 2-6 (pre-provider): beneficiary lifecycle, operation
// creation, attempt/outbox, worker reservation with fencing, UNKNOWN and
// reconciliation review. No provider call exists in this module; nothing
// here sends money. Raw SQL is used so database constraints stay the final
// line of defence.

async function requirePermission(actorId: string | undefined, permission: Permission): Promise<string> {
  if (!actorId || !(await permissionService.hasPermission(actorId, permission))) {
    throw new AuthorizationError(`${permission} is required`);
  }
  return actorId;
}

async function audit(tx: any, operationId: string | null, actorId: string, event: string, details?: unknown) {
  await tx.$executeRawUnsafe(
    `INSERT INTO payout_operation_audit (id, "operationId", "actorId", event, details, "createdAt")
     VALUES ($1,$2,$3,$4,$5::jsonb,now())`,
    randomUUID(), operationId, actorId, event, details ? JSON.stringify(details) : null
  );
}

export const payoutOperationService = {
  // Phase 2 — beneficiary reference lifecycle
  async registerBeneficiary(actorId: string | undefined, settlementId: string, reference: string) {
    const actor = await requirePermission(actorId, 'settlements.beneficiary_reference.write');
    if (!reference?.trim()) throw new ValidationError('beneficiary reference is required');
    const id = randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO beneficiary_references (id, "settlementId", reference, status, "registeredById", "createdAt", "updatedAt")
       VALUES ($1,$2,$3,'registered',$4,now(),now())`,
      id, settlementId, reference, actor
    );
    return { id, settlementId, status: 'registered' };
  },

  async decideBeneficiary(
    actorId: string | undefined,
    referenceId: string,
    settlementId: string,
    decision: 'approved' | 'rejected',
    reason?: string
  ) {
    const actor = await requirePermission(actorId, 'settlements.beneficiary_reference.approve');
    if (decision === 'rejected' && !reason?.trim()) {
      throw new ValidationError('rejection reason is required');
    }
    // Atomic conditional transition; registrar can never decide own reference.
    const count = await prisma.$executeRawUnsafe(
      `UPDATE beneficiary_references
       SET status=$1, "approvedById"=$2, "rejectionReason"=$3, "updatedAt"=now()
       WHERE id=$4 AND "settlementId"=$5 AND status='registered' AND "registeredById" <> $2`,
      decision, actor, decision === 'rejected' ? reason : null, referenceId, settlementId
    );
    if (count !== 1) {
      throw new ValidationError('beneficiary reference is not decidable by this actor');
    }
    return { id: referenceId, status: decision };
  },

  // Phase 3 — one operation per settlement, frozen content
  async createOperation(actorId: string | undefined, settlementId: string, beneficiaryReferenceId: string) {
    const actor = await requirePermission(actorId, 'settlements.payout.execute');
    const rows = await prisma.$queryRawUnsafe<any[]>(
      `SELECT amount, currency FROM settlements WHERE id=$1`, settlementId
    );
    if (!rows.length) throw new ValidationError('settlement not found');
    // Separation: executor differs from registrar and approver.
    const refs = await prisma.$queryRawUnsafe<any[]>(
      `SELECT "registeredById", "approvedById" FROM beneficiary_references
       WHERE id=$1 AND "settlementId"=$2 AND status='approved'`,
      beneficiaryReferenceId, settlementId
    );
    if (!refs.length) throw new ValidationError('approved beneficiary reference required');
    if (refs[0].registeredById === actor || refs[0].approvedById === actor) {
      throw new AuthorizationError('executor must differ from registrar and approver');
    }
    const id = randomUUID();
    const snapshot = {
      settlementId, beneficiaryReferenceId,
      amount: String(rows[0].amount), currency: rows[0].currency,
    };
    await prisma.$executeRawUnsafe(
      `INSERT INTO settlement_payout_operations
         (id, "settlementId", "beneficiaryReferenceId", "initiatingActorId", snapshot, amount, currency, "idempotencyKey", "createdAt", "updatedAt")
       VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,now(),now())`,
      id, settlementId, beneficiaryReferenceId, actor,
      JSON.stringify(snapshot), rows[0].amount, rows[0].currency,
      `settlement:${settlementId}`
    );
    return { id, settlementId, status: 'created' };
  },

  // Phase 4 — attempt + outbox atomically, same frozen operation content
  async createAttempt(actorId: string | undefined, operationId: string) {
    const ops = await prisma.$queryRawUnsafe<any[]>(
      `SELECT "initiatingActorId", status FROM settlement_payout_operations WHERE id=$1`, operationId
    );
    if (!ops.length) throw new ValidationError('operation not found');
    await requirePermission(actorId, 'settlements.payout.execute');
    if (ops[0].status === 'unknown' || ops[0].status === 'succeeded') {
      throw new ValidationError(`operation is ${ops[0].status}; no new attempt`);
    }
    const attemptId = randomUUID();
    await prisma.$transaction(async (tx) => {
      const next = await tx.$queryRawUnsafe<any[]>(
        `SELECT COALESCE(MAX("attemptNumber"),0)+1 AS n FROM settlement_payout_attempts WHERE "operationId"=$1`,
        operationId
      );
      await tx.$executeRawUnsafe(
        `INSERT INTO settlement_payout_attempts (id, "operationId", "attemptNumber", status, "createdAt", "updatedAt")
         VALUES ($1,$2,$3,'ready',now(),now())`,
        attemptId, operationId, Number(next[0].n)
      );
      await tx.$executeRawUnsafe(
        `INSERT INTO settlement_payout_outbox (id, "attemptId", status, "createdAt", "updatedAt")
         VALUES ($1,$2,'pending',now(),now())`,
        randomUUID(), attemptId
      );
    });
    return { attemptId, operationId, status: 'ready' };
  },

  // Phase 5 — worker reservation by operation id only; identity comes from
  // the durable record, never from the job payload. Reserved may be
  // recovered with a new fencing token; sending may not.
  async reserveAttempt(operationId: string) {
    const ops = await prisma.$queryRawUnsafe<any[]>(
      `SELECT "initiatingActorId" FROM settlement_payout_operations WHERE id=$1`, operationId
    );
    if (!ops.length) throw new ValidationError('operation not found');
    await requirePermission(ops[0].initiatingActorId, 'settlements.payout.execute');
    const token = randomUUID();
    const rows = await prisma.$queryRawUnsafe<any[]>(
      `UPDATE settlement_payout_attempts SET status='reserved', "fencingToken"=$1, "updatedAt"=now()
       WHERE "operationId"=$2 AND status IN ('ready','reserved')
       RETURNING id`,
      token, operationId
    );
    if (!rows.length) throw new ValidationError('no reservable attempt');
    return { attemptId: rows[0].id, fencingToken: token };
  },

  // Last authorization check is atomic with the sending transition.
  // No provider call follows in this phase.
  async markSending(operationId: string, attemptId: string, fencingToken: string) {
    const ops = await prisma.$queryRawUnsafe<any[]>(
      `SELECT "initiatingActorId" FROM settlement_payout_operations WHERE id=$1`, operationId
    );
    if (!ops.length) throw new ValidationError('operation not found');
    // Revocation linearization: the grant row is locked FOR UPDATE inside
    // the same transaction as the conditional sending transition. A
    // revocation committed first is seen and blocks sending; a revocation
    // arriving after this transaction commits does not cancel an effect
    // that already passed the atomic check.
    await prisma.$transaction(async (tx) => {
      const grants = await tx.$queryRawUnsafe<any[]>(
        `SELECT id FROM user_permissions
         WHERE "userId"=$1 AND permission='settlements.payout.execute'
           AND "revokedAt" IS NULL AND ("expiresAt" IS NULL OR "expiresAt" > now())
         FOR UPDATE`,
        ops[0].initiatingActorId
      );
      if (!grants.length) throw new AuthorizationError('settlements.payout.execute is required');
      const count = await tx.$executeRawUnsafe(
        `UPDATE settlement_payout_attempts SET status='sending', "updatedAt"=now()
         WHERE id=$1 AND "operationId"=$2 AND status='reserved' AND "fencingToken"=$3`,
        attemptId, operationId, fencingToken
      );
      if (count !== 1) throw new ValidationError('attempt is not reserved by this worker');
      await audit(tx, operationId, ops[0].initiatingActorId, 'attempt_sending', { attemptId });
    });
    return { attemptId, status: 'sending' };
  },

  // Phase 6 — uncertain outcome: UNKNOWN, never auto-retried.
  async markUnknown(operationId: string, attemptId: string, fencingToken: string) {
    const count = await prisma.$executeRawUnsafe(
      `UPDATE settlement_payout_attempts SET status='unknown', "updatedAt"=now()
       WHERE id=$1 AND "operationId"=$2 AND status='sending' AND "fencingToken"=$3`,
      attemptId, operationId, fencingToken
    );
    if (count !== 1) throw new ValidationError('attempt is not in sending state');
    await prisma.$executeRawUnsafe(
      `UPDATE settlement_payout_operations SET status='unknown', "updatedAt"=now() WHERE id=$1`,
      operationId
    );
    return { operationId, status: 'unknown' };
  },

  // Reconciliation: independent reviewer, documented outcome. Confirmed
  // non-execution reopens attempt creation; confirmed execution closes.
  async reconcile(
    actorId: string | undefined,
    operationId: string,
    outcome: 'not_executed' | 'executed',
    evidence: string
  ) {
    const actor = await requirePermission(actorId, 'settlements.reconciliation.review');
    if (!evidence?.trim()) throw new ValidationError('reconciliation evidence is required');
    const ops = await prisma.$queryRawUnsafe<any[]>(
      `SELECT "initiatingActorId", status, "reconciliationReviewerId" FROM settlement_payout_operations WHERE id=$1`, operationId
    );
    if (!ops.length || ops[0].status !== 'unknown') {
      throw new ValidationError('operation is not awaiting reconciliation');
    }
    if (ops[0].initiatingActorId === actor) {
      throw new AuthorizationError('reconciliation reviewer must be independent of the executor');
    }
    if (!ops[0].reconciliationReviewerId) {
      // First reviewer proposes; financial closure needs a second approver.
      await prisma.$transaction(async (tx) => {
        const count = await tx.$executeRawUnsafe(
          `UPDATE settlement_payout_operations
           SET "reconciliationReviewerId"=$1, "reconciliationOutcome"=$2, "reconciliationEvidence"=$3, "updatedAt"=now()
           WHERE id=$4 AND status='unknown' AND "reconciliationReviewerId" IS NULL`,
          actor, outcome, evidence, operationId
        );
        if (count !== 1) throw new ValidationError('operation state changed');
        await audit(tx, operationId, actor, 'reconciliation_proposed', { outcome });
      });
      return { operationId, status: 'unknown', reviewedBy: actor, awaitingSecondApproval: true };
    }
    if (ops[0].reconciliationReviewerId === actor) {
      throw new AuthorizationError('second approver must differ from the first reviewer');
    }
    const next = outcome === 'executed' ? 'succeeded' : 'created';
    await prisma.$transaction(async (tx) => {
      const count = await tx.$executeRawUnsafe(
        `UPDATE settlement_payout_operations
         SET status=$1, "reconciliationApproverId"=$2, "updatedAt"=now()
         WHERE id=$3 AND status='unknown' AND "reconciliationReviewerId" IS NOT NULL`,
        next, actor, operationId
      );
      if (count !== 1) throw new ValidationError('operation state changed');
      await audit(tx, operationId, actor, 'reconciliation_closed', { outcome });
    });
    return { operationId, status: next, reviewedBy: ops[0].reconciliationReviewerId, approvedBy: actor };
  },
};
