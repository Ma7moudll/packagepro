import { FastifyPluginAsync } from 'fastify';
import { poController } from './po.controller';

export const poRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.post('/orders/:id/create-po', async (request, reply) => {
    return poController.createPO(request, reply);
  });

  fastify.get('/purchase-orders/:id', async (request, reply) => {
    return poController.getPO(request, reply);
  });

  fastify.post('/purchase-orders/:id/confirm', async (request, reply) => {
    return poController.confirmPO(request, reply);
  });

  // Mission Stage 4: the deposit-gated send + documented cancel.
  fastify.post('/purchase-orders/:id/send', async (request, reply) => {
    return poController.sendPO(request, reply);
  });

  fastify.post('/purchase-orders/:id/cancel', async (request, reply) => {
    return poController.cancelPO(request, reply);
  });

  // Phase D (DEC-5): administrative notification resend.
  fastify.post('/purchase-orders/:id/resend-notification', async (request, reply) => {
    return poController.resendPONotification(request, reply);
  });
};
