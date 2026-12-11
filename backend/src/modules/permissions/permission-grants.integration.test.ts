import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '../../lib/prisma';
import { permissionService } from './permission.service';

// R20-A — isolated PostgreSQL only. Manager grants are seeded directly as a
// test fixture simulating the out-of-application bootstrap; no bootstrap
// path exists in application code.
const enabled =
  process.env.PACKAGEPRO_R20A_ISOLATED_DB === 'yes' &&
  /phasee_/.test(process.env.DATABASE_URL ?? '');

describe.skipIf(!enabled)('permission grants (R20-A)', () => {
  const s = Date.now().toString(36);
  const mgr = [1, 2, 3, 4].map((n) => `r20a-mgr${n}-${s}`);
  const target = `r20a-target-${s}`;
  const adminNoGrant = `r20a-admin-${s}`;

  beforeAll(async () => {
    for (const [i, id] of mgr.entries()) {
      await prisma.userPermission.create({
        data: { userId: id, permission: 'security.permissions.manage', grantRequestId: `r20a-seed-${i}-${s}` },
      });
    }
  });

  afterAll(async () => {
    await prisma.userPermission.deleteMany({ where: { userId: { in: [...mgr, target] } } });
    await prisma.permissionGrantRequest.deleteMany({ where: { targetUserId: target } });
    await prisma.$disconnect();
  });

  it('admin without explicit grant has no financial permission', async () => {
    expect(await permissionService.hasPermission(adminNoGrant, 'settlements.payout.execute')).toBe(false);
    await expect(
      permissionService.requestGrant(adminNoGrant, target, 'settlements.payout.execute', 'x')
    ).rejects.toThrow();
  });

  it('unknown permission is refused', async () => {
    await expect(
      permissionService.requestGrant(mgr[0], target, 'made.up.permission', 'x')
    ).rejects.toThrow(/Unknown permission/);
  });

  it('full lifecycle with four distinct people; same person cannot repeat a step', async () => {
    const req = await permissionService.requestGrant(mgr[0], target, 'settlements.payout.execute', 'ops');
    await expect(permissionService.reviewGrant(mgr[0], req.id)).rejects.toThrow();
    await expect(permissionService.activateGrant(mgr[3], req.id)).rejects.toThrow();
    await permissionService.reviewGrant(mgr[1], req.id);
    await expect(permissionService.approveGrant(mgr[1], req.id)).rejects.toThrow();
    await permissionService.approveGrant(mgr[2], req.id);
    await permissionService.activateGrant(mgr[3], req.id);
    expect(await permissionService.hasPermission(target, 'settlements.payout.execute')).toBe(true);
    await expect(permissionService.activateGrant(mgr[3], req.id)).rejects.toThrow();
    // revoke: new actions refused immediately (database check, not session)
    await permissionService.revokeGrant(mgr[3], req.id, 'rotation');
    expect(await permissionService.hasPermission(target, 'settlements.payout.execute')).toBe(false);
    await expect(permissionService.revokeGrant(mgr[3], req.id, 'again')).rejects.toThrow();
  });

  it('rejected request cannot be reopened', async () => {
    const req = await permissionService.requestGrant(mgr[0], target, 'security.audit.read', 'audit');
    await permissionService.rejectGrant(mgr[1], req.id, 'not justified');
    await expect(permissionService.reviewGrant(mgr[2], req.id)).rejects.toThrow();
  });

  it('expired grant does not permit action', async () => {
    await prisma.userPermission.create({
      data: {
        userId: target,
        permission: 'settlements.reconciliation.review',
        grantRequestId: `r20a-expired-${s}`,
        expiresAt: new Date(Date.now() - 1000),
      },
    });
    expect(await permissionService.hasPermission(target, 'settlements.reconciliation.review')).toBe(false);
  });

  it('concurrent activation produces exactly one grant (R20-A.6)', async () => {
    const req = await permissionService.requestGrant(mgr[0], target, 'security.audit.read', 'audit');
    await permissionService.reviewGrant(mgr[1], req.id);
    await permissionService.approveGrant(mgr[2], req.id);
    const results = await Promise.allSettled([
      permissionService.activateGrant(mgr[3], req.id),
      permissionService.activateGrant(mgr[3], req.id),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const grants = await prisma.userPermission.count({ where: { grantRequestId: req.id } });
    expect(grants).toBe(1);
    await expect(permissionService.revokeGrant(adminNoGrant, req.id, 'nope')).rejects.toThrow();
  });

  it('grant creation failure inside transaction rolls back activation (R20-A.8)', async () => {
    const req = await permissionService.requestGrant(mgr[0], target, 'settlements.beneficiary_reference.write', 'ops');
    await permissionService.reviewGrant(mgr[1], req.id);
    await permissionService.approveGrant(mgr[2], req.id);
    // Pre-existing conflicting grant: activation reaches grant creation
    // inside the transaction and fails on the uniqueness constraint.
    const conflict = await prisma.userPermission.create({
      data: { userId: target, permission: 'settlements.beneficiary_reference.write', grantRequestId: req.id },
    });
    await expect(permissionService.activateGrant(mgr[3], req.id)).rejects.toThrow();
    const after = await prisma.permissionGrantRequest.findUniqueOrThrow({ where: { id: req.id } });
    expect(after.status).toBe('approved');
    expect(after.activatedById).toBeNull();
    const grants = await prisma.userPermission.findMany({ where: { grantRequestId: req.id } });
    expect(grants).toHaveLength(1);
    expect(grants[0].id).toBe(conflict.id);
  });
});
