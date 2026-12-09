import { FastifyReply, FastifyRequest } from 'fastify';
import { AuthenticatedRequest } from '../../types';
import {
  dismissRoutingReview,
  getRoutingReview,
  listRoutingReviews,
  resolveRoutingReview,
} from './routing-review.service';

/**
 * Phase B (F2, B3): the admin surface for supplier routing
 * reviews. Every route is ADMIN-gated in admin.routes.ts
 * (requireAdmin runs first, like every route in that file);
 * the actor is taken from the authenticated context only —
 * nothing in the body can name or spoof an actor. These are
 * internal operations endpoints: a review carries the engine's
 * failure reason and the admin's decision, never a supplier
 * cost, and no customer- or vendor-facing route reads it.
 */
export class RoutingReviewController {
  async listReviews(request: FastifyRequest, reply: FastifyReply) {
    const query = (request.query ?? {}) as { status?: string; orderId?: string };
    const data = await listRoutingReviews({
      status: typeof query.status === 'string' ? query.status : undefined,
      orderId: typeof query.orderId === 'string' ? query.orderId : undefined,
    });
    return reply.send({ success: true, data });
  }

  async getReview(request: FastifyRequest, reply: FastifyReply) {
    const reviewId = (request.params as { id: string }).id;
    const data = await getRoutingReview(reviewId);
    return reply.send({ success: true, data });
  }

  /** Record the admin's alternative selection on the OPEN row. */
  async resolveReview(request: FastifyRequest, reply: FastifyReply) {
    const reviewId = (request.params as { id: string }).id;
    const actor = (request as AuthenticatedRequest).user;
    const body = (request.body ?? {}) as { alternativeVendorId?: unknown; note?: unknown };
    const data = await resolveRoutingReview(actor.userId, reviewId, body);
    return reply.send({ success: true, data });
  }

  /** Dismiss the review (a note is required). */
  async dismissReview(request: FastifyRequest, reply: FastifyReply) {
    const reviewId = (request.params as { id: string }).id;
    const actor = (request as AuthenticatedRequest).user;
    const body = (request.body ?? {}) as { note?: unknown };
    const data = await dismissRoutingReview(actor.userId, reviewId, body);
    return reply.send({ success: true, data });
  }
}

export const routingReviewController = new RoutingReviewController();
