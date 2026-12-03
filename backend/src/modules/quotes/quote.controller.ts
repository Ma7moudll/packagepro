import { FastifyRequest, FastifyReply } from 'fastify';
import type { AuthenticatedRequest } from '../../middleware/auth.middleware';
import {
  beginQuoteRequestReview,
  composeQuote,
  createQuoteRequest,
  getMyQuoteRequest,
  getQuoteRequestAdmin,
  issueQuote,
  listMyQuoteRequests,
  listQuoteRequestsAdmin,
  respondToQuote,
  updateQuoteRequestNotes,
} from './quote.service';

/**
 * Batch T211m — roadmap step 2: the quote lifecycle's HTTP
 * surface. Customer handlers run after `authenticate` (the
 * routes file) and read only the caller's own requests through
 * the service's customer projection; admin handlers run after
 * `requireAdmin` and use the admin views. All behaviour —
 * validation, lifecycle, composition arithmetic, projections —
 * lives in quote.service.ts; this class only adapts HTTP.
 */
export class QuoteController {
  // ---------------------------------------------------------------
  // Customer
  // ---------------------------------------------------------------

  async createMine(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as AuthenticatedRequest).user;
    const view = await createQuoteRequest(user.userId, request.body ?? {});
    return reply.status(201).send({ success: true, data: view });
  }

  async listMine(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as AuthenticatedRequest).user;
    const { items, total, page, limit } = await listMyQuoteRequests(
      user.userId,
      (request.query ?? {}) as Record<string, unknown>,
    );
    return reply.send({
      success: true,
      data: items,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  }

  async getMine(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as AuthenticatedRequest).user;
    const { id } = request.params as { id: string };
    const view = await getMyQuoteRequest(user.userId, id);
    return reply.send({ success: true, data: view });
  }

  async accept(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as AuthenticatedRequest).user;
    const { id } = request.params as { id: string };
    const view = await respondToQuote(user.userId, id, 'accept');
    return reply.send({ success: true, data: view });
  }

  async decline(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as AuthenticatedRequest).user;
    const { id } = request.params as { id: string };
    const view = await respondToQuote(user.userId, id, 'decline');
    return reply.send({ success: true, data: view });
  }

  // ---------------------------------------------------------------
  // Admin (the G3 review queue + G6 composition + G7 issue)
  // ---------------------------------------------------------------

  async listAdmin(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as AuthenticatedRequest).user;
    const { items, total, page, limit } = await listQuoteRequestsAdmin(
      user.userId,
      (request.query ?? {}) as Record<string, unknown>,
    );
    return reply.send({
      success: true,
      data: items,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  }

  async getAdmin(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as AuthenticatedRequest).user;
    const { id } = request.params as { id: string };
    const view = await getQuoteRequestAdmin(id, user.userId);
    return reply.send({ success: true, data: view });
  }

  async beginReview(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as AuthenticatedRequest).user;
    const { id } = request.params as { id: string };
    const view = await beginQuoteRequestReview(user.userId, id);
    return reply.send({ success: true, data: view });
  }

  async updateNotes(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as AuthenticatedRequest).user;
    const { id } = request.params as { id: string };
    const view = await updateQuoteRequestNotes(user.userId, id, (request.body ?? {}) as {
      internalNotes?: unknown;
    });
    return reply.send({ success: true, data: view });
  }

  async compose(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as AuthenticatedRequest).user;
    const { id } = request.params as { id: string };
    const view = await composeQuote(user.userId, id, request.body ?? {});
    return reply.status(201).send({ success: true, data: view });
  }

  async issue(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as AuthenticatedRequest).user;
    const { id, quoteId } = request.params as { id: string; quoteId: string };
    const view = await issueQuote(user.userId, id, quoteId);
    return reply.send({ success: true, data: view });
  }
}

export const quoteController = new QuoteController();
