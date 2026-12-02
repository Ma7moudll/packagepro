import { ERROR_REASONS } from '../../utils/error-reasons';
import { ConflictError, ValidationError } from '../../utils/errors';
import { prisma } from '../../lib/prisma';
import { FastifyRequest, FastifyReply } from 'fastify';
import { getPaymentProvider } from '../../integrations/payments/registry';
import { z } from 'zod';
import { authenticate, AuthenticatedRequest } from '../../middleware/auth.middleware';
import { requireAdmin } from '../../middleware/rbac';
import {
  confirmBankTransferPayment,
  listPendingBankTransfers,
} from '../../integrations/payments/egyptian.providers';

const createPaymentIntentSchema = z.object({
  orderId: z.string(),
});

export class PaymentController {
  async createPaymentIntent(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    const user = (request as AuthenticatedRequest).user;
    const body = createPaymentIntentSchema.parse(request.body);

    // Get order and verify ownership
    const order = await prisma.order.findUnique({
      where: { id: body.orderId },
      include: {
        customer: true,
      },
    });

    if (!order) {
      return reply.status(404).send({
        success: false,
        error: 'Order not found',
      });
    }

    if (order.customer.userId !== user.userId) {
      return reply.status(403).send({
        success: false,
        error: 'Access denied',
      });
    }

    const attempt=await prisma.checkoutAttempt.findUnique({where:{orderId:body.orderId}});
    if(attempt)throw new ConflictError('This order has a saved checkout. Recover that attempt instead of creating another payment', ERROR_REASONS.CHECKOUT_SAVED_ATTEMPT);

    const payment = await getPaymentProvider().createPayment({
      orderId: body.orderId,
      amount: Number(order.total),
      currency: order.currency?.toLowerCase() || (()=>{throw new ConflictError('Order currency requires review before payment', ERROR_REASONS.PAYMENT_CURRENCY_REVIEW)})(),
      customerEmail: user.email,
    });

    return reply.send({
      success: true,
      data: {
        clientSecret: payment.clientSecret,
        paymentIntentId: payment.providerRef,
      },
    });
  }

  // Batch T73: admin confirmation that a manual bank-transfer
  // payment has arrived. Admin-only (requireAdmin, the checkout
  // admin endpoints' pattern). The service function owns the
  // state rules (idempotent capture, amount must equal the order
  // total, terminal states refused).
  async confirmManualPayment(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    await requireAdmin(request, reply);
    const { orderId } = request.params as { orderId: string };
    const actor = (request as AuthenticatedRequest).user;
    if (!actor?.userId) throw new ValidationError('A confirming admin is required');
    const payment = await confirmBankTransferPayment(orderId, actor.userId);
    return reply.send({
      success: true,
      data: {
        orderId: payment.orderId,
        status: payment.status,
        capturedAt: payment.capturedAt,
      },
    });
  }

  // Batch T77: the pending-transfers list for the admin
  // confirmation queue. Admin-only, same gate as the confirm.
  async listPendingTransfers(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    await requireAdmin(request, reply);
    const data = await listPendingBankTransfers();
    return reply.send({ success: true, data });
  }
}

export const paymentController = new PaymentController();
