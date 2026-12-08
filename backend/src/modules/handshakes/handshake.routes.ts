import { FastifyPluginAsync } from 'fastify';
import { handshakeService } from './handshake.service';
import { projectHandshakeForVendor } from '../vendors/vendor-view';
import { requireRoles, requireVendorProfile } from '../../middleware/rbac';
import { prisma } from '../../lib/prisma';
import { AuthorizationError, ValidationError } from '../../utils/errors';
import { z } from 'zod';

/**
 * Assert the authenticated VENDOR owns the handshake before acting on it.
 * ADMIN bypasses (platform operations).
 */
async function assertHandshakeOwnership(
  handshakeId: string,
  user: { role: string; userId: string }
): Promise<void> {
  if (user.role === 'ADMIN') return;

  const handshake = await prisma.handshake.findUnique({
    where: { id: handshakeId },
    select: { vendorId: true },
  });
  if (!handshake) {
    // Let the service layer raise the canonical NotFoundError.
    return;
  }

  const vendor = await prisma.vendor.findUnique({ where: { userId: user.userId } });
  if (!vendor || vendor.id !== handshake.vendorId) {
    throw new AuthorizationError('You do not have access to this handshake');
  }
}

export const handshakeRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.post('/handshakes', async (request, reply) => {
    await requireRoles(request, reply, 'ADMIN');
    const body = z.object({
      poId: z.string(),
      vendorId: z.string(),
    }).parse(request.body);

    const handshake = await handshakeService.createHandshake(body.poId, body.vendorId);

    return reply.send({
      success: true,
      data: handshake,
    });
  });

  // Handshakes for the signed-in vendor's portal (pending first, then recent).
  fastify.get('/vendors/handshakes', async (request, reply) => {
    const { vendor } = await requireVendorProfile(request, reply);

    const handshakes = await prisma.handshake.findMany({
      where: { vendorId: vendor.id },
      orderBy: [{ status: 'asc' }, { expiresAt: 'asc' }],
      take: 100,
      include: {
        purchaseOrder: {
          include: {
            order: {
              select: {
                id: true,
                orderNumber: true,
                status: true,
                // Mission Stage 4: item SPECIFICATIONS only. The
                // pre-Stage-4 `items: true` handed the vendor the
                // full order-item rows, including the customer's
                // unitPrice/totalPrice — customer pricing is not
                // the vendor's data (the po-vendor-view allowlist
                // is the house standard).
                items: {
                  select: {
                    id: true,
                    productType: true,
                    quantity: true,
                    dimensions: true,
                    material: true,
                    color: true,
                    finish: true,
                    sku: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    return reply.send({
      success: true,
      data: handshakes.map((h: any) => projectHandshakeForVendor(h)),
    });
  });

  fastify.post('/handshakes/:id/accept', async (request, reply) => {
    const user = await requireRoles(request, reply, 'VENDOR', 'ADMIN');
    const handshakeId = (request.params as { id: string }).id;
    await assertHandshakeOwnership(handshakeId, user);

    const handshake = await handshakeService.acceptHandshake(handshakeId, user.userId);

    return reply.send({
      success: true,
      data: user.role === 'ADMIN' ? handshake : projectHandshakeForVendor(handshake),
    });
  });

  fastify.post('/handshakes/:id/reject', async (request, reply) => {
    const user = await requireRoles(request, reply, 'VENDOR', 'ADMIN');
    const handshakeId = (request.params as { id: string }).id;
    await assertHandshakeOwnership(handshakeId, user);

    // Mission Stage 4: a rejection reason is required — it is
    // recorded on the purchase order itself.
    // Phase 4.1.1: convert a zod failure at this parse site to
    // the ValidationError the service layer raises for the same
    // condition (the house pattern, cf. modules/public/
    // form-submission.ts). A raw ZodError carries no statusCode,
    // so the global handler mapped a missing reason to 500
    // instead of 400.
    let body: { reason: string };
    try {
      body = z.object({
        reason: z.string().min(1).max(1000),
      }).parse(request.body);
    } catch (error) {
      if (error instanceof z.ZodError) {
        throw new ValidationError(
          error.issues[0]?.message ?? 'A rejection reason is required',
          error.issues,
        );
      }
      throw error;
    }

    const handshake = await handshakeService.rejectHandshake(handshakeId, body.reason, user.userId);

    return reply.send({
      success: true,
      data: user.role === 'ADMIN' ? handshake : projectHandshakeForVendor(handshake),
    });
  });
};
