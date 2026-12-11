import { prisma } from '../../lib/prisma';
import { ValidationError, AuthorizationError, NotFoundError } from '../../utils/errors';
import { isKnownPermission, type Permission } from './permissions';

const MANAGE: Permission = 'security.permissions.manage';

/**
 * R20-A — permission grant lifecycle. Every step requires
 * security.permissions.manage held as an explicit grant (Admin role alone
 * grants nothing), and no person may perform two steps of the same request.
 * Transitions are conditional atomic updates: a concurrent loser fails its
 * condition instead of skipping approval or double-activating.
 * Bootstrap of the first manager is an out-of-application procedure and is
 * deliberately not implemented here.
 */
export class PermissionService {
  async hasPermission(userId: string, permission: Permission): Promise<boolean> {
    const grant = await prisma.userPermission.findFirst({
      where: {
        userId,
        permission,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      select: { id: true },
    });
    return grant !== null;
  }

  private async requireManage(actorId: string): Promise<void> {
    if (!(await this.hasPermission(actorId, MANAGE))) {
      throw new AuthorizationError('security.permissions.manage is required');
    }
  }

  async requestGrant(actorId: string, targetUserId: string, permission: string, reason: string, expiresAt?: Date) {
    await this.requireManage(actorId);
    if (!isKnownPermission(permission)) {
      throw new ValidationError(`Unknown permission: ${permission}`);
    }
    if (actorId === targetUserId) {
      throw new ValidationError('Self-grant requests are forbidden');
    }
    return prisma.permissionGrantRequest.create({
      data: { permission, targetUserId, requestedById: actorId, reason, expiresAt },
    });
  }

  private async transition(
    actorId: string,
    requestId: string,
    from: 'requested' | 'reviewed' | 'approved',
    to: 'reviewed' | 'approved' | 'activated' | 'rejected',
    actorField: 'reviewedById' | 'approvedById' | 'activatedById',
    extra: Record<string, unknown> = {}
  ) {
    await this.requireManage(actorId);
    const req = await prisma.permissionGrantRequest.findUnique({ where: { id: requestId } });
    if (!req) throw new NotFoundError('PermissionGrantRequest');
    const priorActors = [req.requestedById, req.reviewedById, req.approvedById].filter(Boolean);
    if (priorActors.includes(actorId)) {
      throw new ValidationError('The same person cannot perform two steps of one grant request');
    }
    const updated = await prisma.permissionGrantRequest.updateMany({
      where: { id: requestId, status: from },
      data: { status: to, [actorField]: actorId, ...extra },
    });
    if (updated.count === 0) {
      throw new ValidationError(`Grant request is not in ${from} status`);
    }
    return prisma.permissionGrantRequest.findUniqueOrThrow({ where: { id: requestId } });
  }

  reviewGrant(actorId: string, requestId: string) {
    return this.transition(actorId, requestId, 'requested', 'reviewed', 'reviewedById');
  }

  approveGrant(actorId: string, requestId: string) {
    return this.transition(actorId, requestId, 'reviewed', 'approved', 'approvedById');
  }

  async activateGrant(actorId: string, requestId: string) {
    await this.requireManage(actorId);
    // R20-A.6: activation is one transaction — conditional transition and
    // grant creation commit or roll back together, so no activated request
    // without a grant and no grant without an activated request can persist.
    return prisma.$transaction(async (tx) => {
      const req = await tx.permissionGrantRequest.findUnique({ where: { id: requestId } });
      if (!req) throw new NotFoundError('PermissionGrantRequest');
      const priorActors = [req.requestedById, req.reviewedById, req.approvedById].filter(Boolean);
      if (priorActors.includes(actorId)) {
        throw new ValidationError('The same person cannot perform two steps of one grant request');
      }
      const updated = await tx.permissionGrantRequest.updateMany({
        where: { id: requestId, status: 'approved' },
        data: { status: 'activated', activatedById: actorId },
      });
      if (updated.count !== 1) {
        throw new ValidationError('Grant request is not in approved status');
      }
      await tx.userPermission.create({
        data: {
          userId: req.targetUserId,
          permission: req.permission,
          grantRequestId: req.id,
          expiresAt: req.expiresAt,
        },
      });
      return tx.permissionGrantRequest.findUniqueOrThrow({ where: { id: requestId } });
    });
  }

  async rejectGrant(actorId: string, requestId: string, rejectionReason: string) {
    await this.requireManage(actorId);
    const req = await prisma.permissionGrantRequest.findUnique({ where: { id: requestId } });
    if (!req) throw new NotFoundError('PermissionGrantRequest');
    if (req.requestedById === actorId) {
      throw new ValidationError('The requester cannot reject their own request');
    }
    const updated = await prisma.permissionGrantRequest.updateMany({
      where: { id: requestId, status: { in: ['requested', 'reviewed', 'approved'] } },
      data: { status: 'rejected', rejectionReason },
    });
    if (updated.count === 0) {
      throw new ValidationError('Grant request cannot be rejected from its current status');
    }
    return prisma.permissionGrantRequest.findUniqueOrThrow({ where: { id: requestId } });
  }

  async revokeGrant(actorId: string, requestId: string, revokeReason: string) {
    await this.requireManage(actorId);
    const updated = await prisma.permissionGrantRequest.updateMany({
      where: { id: requestId, status: 'activated' },
      data: { status: 'revoked' },
    });
    if (updated.count === 0) {
      throw new ValidationError('Only an activated grant can be revoked');
    }
    await prisma.userPermission.updateMany({
      where: { grantRequestId: requestId, revokedAt: null },
      data: { revokedAt: new Date(), revokedById: actorId, revokeReason },
    });
    return prisma.permissionGrantRequest.findUniqueOrThrow({ where: { id: requestId } });
  }
}

export const permissionService = new PermissionService();
