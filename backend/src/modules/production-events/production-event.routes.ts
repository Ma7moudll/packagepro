import { FastifyPluginAsync } from 'fastify';
import { productionEventController } from './production-event.controller';

export const productionEventRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.post('/admin/production-events/vendor-communication', async (request, reply) => {
    return productionEventController.recordVendorCommunication(request, reply);
  });

  fastify.get('/admin/production-events', async (request, reply) => {
    return productionEventController.listForAdmin(request, reply);
  });

  fastify.get('/production/:id/events', async (request, reply) => {
    return productionEventController.listForProduction(request, reply);
  });
};
