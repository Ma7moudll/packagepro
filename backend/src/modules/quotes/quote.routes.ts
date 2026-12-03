import { FastifyPluginAsync } from 'fastify';
import { quoteController } from './quote.controller';
import { authenticate } from '../../middleware/auth.middleware';
import { requireAdmin } from '../../middleware/rbac';

/**
 * Batch T211m — roadmap step 2: the managed-sourcing quote
 * lifecycle routes. Customer routes are authenticated and reach
 * only the caller's own requests (the service scopes every read
 * by userId and projects through the customer projection);
 * admin routes are ADMIN-gated like the rest of the operations
 * console. No route here is reachable by a vendor, and no route
 * exposes a supplier cost to a customer.
 */
export const quoteRoutes: FastifyPluginAsync = async (fastify) => {
  // Customer: structured capture (G1) + own-request reads and
  // the quote response (G7).
  fastify.post('/quotes/requests', async (request, reply) => {
    await authenticate(request, reply);
    return quoteController.createMine(request, reply);
  });

  fastify.get('/quotes/requests', async (request, reply) => {
    await authenticate(request, reply);
    return quoteController.listMine(request, reply);
  });

  fastify.get('/quotes/requests/:id', async (request, reply) => {
    await authenticate(request, reply);
    return quoteController.getMine(request, reply);
  });

  fastify.post('/quotes/requests/:id/accept', async (request, reply) => {
    await authenticate(request, reply);
    return quoteController.accept(request, reply);
  });

  fastify.post('/quotes/requests/:id/decline', async (request, reply) => {
    await authenticate(request, reply);
    return quoteController.decline(request, reply);
  });

  // Admin: the review queue (G3), composition (G6), issue (G7).
  fastify.get('/admin/quote-requests', async (request, reply) => {
    await requireAdmin(request, reply);
    return quoteController.listAdmin(request, reply);
  });

  fastify.get('/admin/quote-requests/:id', async (request, reply) => {
    await requireAdmin(request, reply);
    return quoteController.getAdmin(request, reply);
  });

  fastify.post('/admin/quote-requests/:id/begin-review', async (request, reply) => {
    await requireAdmin(request, reply);
    return quoteController.beginReview(request, reply);
  });

  fastify.patch('/admin/quote-requests/:id/notes', async (request, reply) => {
    await requireAdmin(request, reply);
    return quoteController.updateNotes(request, reply);
  });

  fastify.post('/admin/quote-requests/:id/quotes', async (request, reply) => {
    await requireAdmin(request, reply);
    return quoteController.compose(request, reply);
  });

  fastify.post('/admin/quote-requests/:id/quotes/:quoteId/issue', async (request, reply) => {
    await requireAdmin(request, reply);
    return quoteController.issue(request, reply);
  });
};
