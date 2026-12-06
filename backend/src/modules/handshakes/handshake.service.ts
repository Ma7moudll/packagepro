import { prisma } from '../../lib/prisma';
import { AuditAction } from '../../types';
import { ConflictError, NotFoundError, ValidationError } from '../../utils/errors';
import { ERROR_REASONS } from '../../utils/error-reasons';
import { logger } from '../../utils/logger';
import {
  settleVendorForDeliveredOrder,
  TERMINAL_ORDER_STATUSES,
} from '../settlements/settlement.service';

export class HandshakeService {
  /**
   * Create handshake request
   */
  async createHandshake(poId: string, vendorId: string): Promise<any> {
    // Verify PO exists
    const po = await prisma.purchaseOrder.findUnique({
      where: { id: poId },
    });

    if (!po) {
      throw new NotFoundError('Purchase Order');
    }

    // Create handshake with 4-hour expiration
    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + 4);

    const handshake = await prisma.handshake.create({
      data: {
        poId,
        vendorId,
        status: 'pending',
        expiresAt,
      },
      include: {
        purchaseOrder: {
          include: {
            order: true,
          },
        },
        vendor: true,
      },
    });

    return handshake;
  }

  /**
   * Accept handshake.
   *
   * SEC-03a: wrapped in a transaction; the order's vendor_confirmed
   * transition is guarded so terminal states (delivered/completed/cancelled)
   * are never overwritten; and if the order is already delivered, the
   * vendor's settlement is ensured in the same transaction (the helper's
   * order-row gate closes the late-confirmation race with the DHL webhook).
   */
  async acceptHandshake(handshakeId: string, actorUserId?: string): Promise<any> {
    const handshake = await prisma.handshake.findUnique({
      where: { id: handshakeId },
    });

    if (!handshake) {
      throw new NotFoundError('Handshake');
    }

    if (handshake.status !== 'pending') {
      throw new Error('Handshake is no longer pending');
    }

    if (new Date() > handshake.expiresAt) {
      throw new Error('Handshake has expired');
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.handshake.update({
        where: { id: handshakeId },
        data: {
          status: 'accepted',
          acceptedAt: new Date(),
        },
      });

      const po = await tx.purchaseOrder.findUnique({
        where: { id: handshake.poId },
      });

      // Mission Stage 4: a cancelled or rejected PO can never be
      // confirmed through a lingering handshake.
      if (po && (po.status === 'cancelled' || po.status === 'rejected')) {
        throw new ConflictError(
          `Purchase order is ${po.status} and can no longer be confirmed`
        );
      }

      if (po) {
        await tx.purchaseOrder.update({
          where: { id: po.id },
          data: {
            status: 'confirmed',
            confirmedAt: new Date(),
          },
        });

        // Guarded transition — a delivered/completed/cancelled order is never
        // moved to vendor_confirmed.
        await tx.order.updateMany({
          where: {
            id: po.orderId,
            status: { notIn: TERMINAL_ORDER_STATUSES },
          },
          data: { status: 'vendor_confirmed' },
        });

        await settleVendorForDeliveredOrder(
          tx,
          po.orderId,
          po.vendorId,
          'handshake-accepted',
          logger
        );

        // Mission Stage 4: the confirmation transition is
        // audited (the route supplies the acting user).
        if (actorUserId) {
          await tx.auditLog.create({
            data: {
              userId: actorUserId,
              action: AuditAction.PO_CONFIRMED,
              resource: `purchase-order:${po.id}`,
              details: { orderId: po.orderId, vendorId: po.vendorId, via: 'handshake' } as any,
              ipAddress: 'unknown',
              userAgent: 'unknown',
              success: true,
            },
          });
        }
      }

      return updated;
    });
  }

  /**
   * Reject handshake.
   *
   * Mission Stage 4: rejection is a purchase-order transition,
   * not just a handshake outcome. A reason is REQUIRED (the
   * pre-Stage-4 optional reason left rejected POs unexplained
   * and indistinguishable from pending ones); the PO moves to
   * 'rejected' with the reason recorded, in the same transaction,
   * and the transition is audited when the route supplies the
   * acting user. A rejected PO is never re-pointed at another
   * vendor — reassignment is a fresh PO through createPO's
   * uncovered-group path.
   */
  async rejectHandshake(handshakeId: string, reason?: string, actorUserId?: string): Promise<any> {
    const trimmed = (reason ?? '').trim();
    if (!trimmed) {
      throw new ValidationError(
        'A rejection reason is required',
        undefined,
        ERROR_REASONS.PO_REJECTION_REASON_REQUIRED,
      );
    }
    const handshake = await prisma.handshake.findUnique({
      where: { id: handshakeId },
    });

    if (!handshake) {
      throw new NotFoundError('Handshake');
    }

    if (handshake.status !== 'pending') {
      throw new ConflictError(`Handshake is ${handshake.status} and can no longer be rejected`);
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.handshake.update({
        where: { id: handshakeId },
        data: {
          status: 'rejected',
          rejectedAt: new Date(),
          rejectionReason: trimmed,
        },
      });

      const po = await tx.purchaseOrder.findUnique({
        where: { id: handshake.poId },
      });
      if (po && po.status === 'pending') {
        await tx.purchaseOrder.update({
          where: { id: po.id },
          data: {
            status: 'rejected',
            rejectedAt: new Date(),
            rejectionReason: trimmed,
          },
        });
        if (actorUserId) {
          await tx.auditLog.create({
            data: {
              userId: actorUserId,
              action: AuditAction.PO_REJECTED,
              resource: `purchase-order:${po.id}`,
              details: { orderId: po.orderId, vendorId: po.vendorId, reason: trimmed } as any,
              ipAddress: 'unknown',
              userAgent: 'unknown',
              success: true,
            },
          });
        }
      }

      return updated;
    });
  }
}

export const handshakeService = new HandshakeService();
