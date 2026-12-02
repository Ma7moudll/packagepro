import { FastifyPluginAsync } from 'fastify';
import { publicStatsService } from './public.service';
import { deliverFormSubmission } from './form-submission';

/**
 * Public (unauthenticated) read-only endpoints. These power marketing
 * pages with REAL aggregates from the database instead of hardcoded numbers.
 */
export const publicRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/public/stats', async (_request, reply) => {
    const stats = await publicStatsService.getStats();
    return reply.send({ success: true, data: stats });
  });

  // Marketing form intake: brief / contact / support / B2B submissions all go
  // to the one configured site-contact email (see form-submission.ts).
  fastify.post(
    '/public/form-submission',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const result = await deliverFormSubmission(request.body);
      return reply.status(201).send({ success: true, data: result });
    }
  );
};
