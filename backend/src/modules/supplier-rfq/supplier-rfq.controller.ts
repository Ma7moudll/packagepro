import { FastifyRequest, FastifyReply } from 'fastify';
import type { AuthenticatedRequest } from '../../middleware/auth.middleware';
import {
  closeSupplierRfq,
  createSupplierRfq,
  decideSupplierRfqResponse,
  declineSupplierRfqInvitation,
  getMySupplierRfq,
  getSupplierRfqAdmin,
  listMySupplierRfqs,
  listSupplierRfqsAdmin,
  respondToSupplierRfq,
} from './supplier-rfq.service';

/**
 * Mission Stage 3 (roadmap step 3): the supplier RFQ cycle's
 * HTTP surface. Admin handlers run after `requireAdmin` (the
 * routes file) and the service re-checks the role on every
 * write. Vendor handlers run after `authenticate` + a VENDOR
 * role check in the service's caller resolution: the vendor is
 * ALWAYS resolved from the caller's userId inside the service,
 * so no vendorId parameter — in the path, query, or body — can
 * widen what a vendor sees. All behaviour lives in
 * supplier-rfq.service.ts; this class only adapts HTTP.
 */
export class SupplierRfqController {
  // ---------------------------------------------------------------
  // Admin
  // ---------------------------------------------------------------

  async create(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as AuthenticatedRequest).user;
    const view = await createSupplierRfq(
      { userId: user.userId, role: user.role },
      request.body ?? {},
    );
    return reply.status(201).send({ success: true, data: view });
  }

  async listAdmin(request: FastifyRequest, reply: FastifyReply) {
    const { items, total, page, limit } = await listSupplierRfqsAdmin(
      (request.query ?? {}) as Record<string, unknown>,
    );
    return reply.send({
      success: true,
      data: items,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  }

  async getAdmin(request: FastifyRequest, reply: FastifyReply) {
    const { id } = request.params as { id: string };
    const view = await getSupplierRfqAdmin(id);
    return reply.send({ success: true, data: view });
  }

  async approve(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as AuthenticatedRequest).user;
    const { id, responseId } = request.params as { id: string; responseId: string };
    const view = await decideSupplierRfqResponse(
      { userId: user.userId, role: user.role },
      id,
      responseId,
      'approve',
    );
    return reply.send({ success: true, data: view });
  }

  async reject(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as AuthenticatedRequest).user;
    const { id, responseId } = request.params as { id: string; responseId: string };
    const view = await decideSupplierRfqResponse(
      { userId: user.userId, role: user.role },
      id,
      responseId,
      'reject',
    );
    return reply.send({ success: true, data: view });
  }

  async close(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as AuthenticatedRequest).user;
    const { id } = request.params as { id: string };
    const view = await closeSupplierRfq({ userId: user.userId, role: user.role }, id);
    return reply.send({ success: true, data: view });
  }

  // ---------------------------------------------------------------
  // Vendor (own invitations + own response only)
  // ---------------------------------------------------------------

  async listMine(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as AuthenticatedRequest).user;
    const items = await listMySupplierRfqs(user.userId);
    return reply.send({ success: true, data: items });
  }

  async getMine(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as AuthenticatedRequest).user;
    const { id } = request.params as { id: string };
    const view = await getMySupplierRfq(user.userId, id);
    return reply.send({ success: true, data: view });
  }

  async respond(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as AuthenticatedRequest).user;
    const { id } = request.params as { id: string };
    const view = await respondToSupplierRfq(user.userId, id, request.body ?? {});
    return reply.send({ success: true, data: view });
  }

  async decline(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as AuthenticatedRequest).user;
    const { id } = request.params as { id: string };
    const view = await declineSupplierRfqInvitation(user.userId, id);
    return reply.send({ success: true, data: view });
  }
}

export const supplierRfqController = new SupplierRfqController();
