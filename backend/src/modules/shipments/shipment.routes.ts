import { FastifyPluginAsync } from 'fastify';
import { shipmentController } from './shipment.controller';

export const shipmentRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.post('/shipments/create/:id', async (request, reply) => {
    return shipmentController.createShipment(request, reply);
  });

  // Phase D (DEC-5): administrative notification resend.
  fastify.post('/shipments/:id/resend-notification', async (request, reply) => {
    return shipmentController.resendShipmentNotification(request, reply);
  });

  fastify.get('/shipments/:id/tracking', async (request, reply) => {
    return shipmentController.getTracking(request, reply);
  });

  fastify.get('/orders/:orderId/shipment', async (request, reply) => {
    return shipmentController.getShipmentByOrder(request, reply);
  });

  // SEC-03a: the DHL webhook is unauthenticated by nature (carrier push).
  // Throttle it hard — forged floods must not drive DB or DHL Track API load.
  // Bosta carrier events use the same provider-verified,
  // forward-only handler; the selected shipping provider is
  // the verification source.
  fastify.post(
    '/webhooks/bosta',
    {
      config: {
        rateLimit: { max: 30, timeWindow: '1 minute' },
      },
    },
    async (request, reply) => {
      return shipmentController.dhlWebhook(request, reply, 'bosta');
    }
  );

  fastify.post(
    '/webhooks/dhl',
    {
      config: {
        rateLimit: { max: 30, timeWindow: '1 minute' },
      },
    },
    async (request, reply) => {
      return shipmentController.dhlWebhook(request, reply);
    }
  );
};
