import { FastifyRequest, FastifyReply } from 'fastify';
import { poService } from './po.service';
import {
  authenticate,
  AuthenticatedRequest,
} from '../../middleware/auth.middleware';
import { requireAdmin } from '../../middleware/rbac';
import { AuthorizationError, ValidationError } from '../../utils/errors';


// Strip credential-bearing relations from PO responses. The vendor
// user record (including its password hash) is never API output.
export function sanitizePo(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizePo);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === 'passwordHash' || k === 'user') continue;
      out[k] = sanitizePo(v);
    }
    return out;
  }
  return value;
}

export class POController {
  /**
   * SEC-04A: ADMIN-only. Previously any authenticated user could trigger
   * routing and create purchase orders.
   */
  async createPO(request: FastifyRequest, reply: FastifyReply) {
    const user = await requireAdmin(request, reply);
    const orderId = (request.params as { id: string }).id;
    // Phase B (B4): directedVendorId is read ONLY here, after
    // requireAdmin — a customer or vendor caller is refused
    // before the body is ever read, and the service re-checks
    // the role. It is a routing instruction, not an eligibility
    // grant: the cost engine verifies the named supplier.
    const body = (request.body ?? {}) as { directedVendorId?: unknown };
    let directedVendorId: string | undefined;
    if (body.directedVendorId !== undefined && body.directedVendorId !== null) {
      if (typeof body.directedVendorId !== 'string' || body.directedVendorId.length === 0) {
        throw new ValidationError('directedVendorId must be a vendor id string');
      }
      directedVendorId = body.directedVendorId;
    }
    const po = await poService.createPO(orderId, user.role, user.userId, directedVendorId);

    return reply.status(201).send({
      success: true,
      data: sanitizePo(po),
    });
  }

  /**
   * Mission Stage 4: send a draft PO to its vendor. ADMIN-only;
   * the service enforces the draft state and the deposit gate.
   */
  async sendPO(request: FastifyRequest, reply: FastifyReply) {
    const user = await requireAdmin(request, reply);
    const poId = (request.params as { id: string }).id;
    const po = await poService.sendPO(poId, {
      userId: user.userId,
      role: user.role,
    });

    return reply.send({
      success: true,
      data: sanitizePo(po),
    });
  }

  /** Phase D (DEC-5): administrative vendor-notification resend. */
  async resendPONotification(request: FastifyRequest, reply: FastifyReply) {
    const user = await requireAdmin(request, reply);
    const poId = (request.params as { id: string }).id;
    const po = await poService.resendPONotification(poId, {
      userId: user.userId,
      role: user.role,
    });
    return reply.send({ success: true, data: po });
  }

  /**
   * Mission Stage 4: cancel a PO as a documented admin action
   * (reason required in the body, audited by the service).
   */
  async cancelPO(request: FastifyRequest, reply: FastifyReply) {
    const user = await requireAdmin(request, reply);
    const poId = (request.params as { id: string }).id;
    const body = (request.body ?? {}) as { reason?: string };
    if (!body.reason?.trim()) {
      throw new ValidationError('A cancellation requires a reason');
    }
    const po = await poService.cancelPO(
      poId,
      { userId: user.userId, role: user.role },
      body.reason,
    );

    return reply.send({
      success: true,
      data: sanitizePo(po),
    });
  }

  async getPO(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    const poId = (request.params as { id: string }).id;
    const po = await poService.getPO(poId, (request as AuthenticatedRequest).user);

    return reply.send({
      success: true,
      data: sanitizePo(po),
    });
  }

  /**
   * SEC-04A: only the vendor who owns the PO or ADMIN. The service
   * enforces ownership (vendorId match) and the pending-only state gate;
   * CUSTOMER (and any other non-vendor, non-admin role) is refused here.
   */
  async confirmPO(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    const user = (request as AuthenticatedRequest).user;
    if (user.role !== 'ADMIN' && user.role !== 'VENDOR') {
      throw new AuthorizationError(
        'Only the owning vendor or an admin can confirm a purchase order'
      );
    }
    const poId = (request.params as { id: string }).id;
    const po = await poService.confirmPO(poId, {
      userId: user.userId,
      role: user.role,
    });

    return reply.send({
      success: true,
      data: sanitizePo(po),
    });
  }
}

export const poController = new POController();
