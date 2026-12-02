import { FastifyPluginAsync } from 'fastify';
import { paymentController } from './payment.controller';

export const paymentRoutes: FastifyPluginAsync = async (fastify) => {
  // Create payment intent
  fastify.post('/payments/create-intent', async (request, reply) => {
    return paymentController.createPaymentIntent(request, reply);
  });

  // Batch T73: admin confirms a manual bank-transfer payment
  // (admin auth is enforced inside the controller method).
  fastify.post('/admin/payments/:orderId/confirm', async (request, reply) => {
    return paymentController.confirmManualPayment(request, reply);
  });

  // Batch T77: the pending-transfers queue (admin-gated in the
  // controller, like the confirm).
  fastify.get('/admin/payments/pending', async (request, reply) => {
    return paymentController.listPendingTransfers(request, reply);
  });
};
