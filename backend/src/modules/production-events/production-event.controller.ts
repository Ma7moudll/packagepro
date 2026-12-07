import { FastifyRequest, FastifyReply } from "fastify";
import { z } from "zod";
import { prisma } from "../../lib/prisma";
import {
  assertProductionOwnership,
  requireRoles,
} from "../../middleware/rbac";
import {
  listProductionEvents,
  recordVendorCommunication,
  VENDOR_COMMUNICATION_CHANNELS,
} from "./production-event.service";

const recordCommunicationSchema = z.object({
  channel: z.enum(VENDOR_COMMUNICATION_CHANNELS),
  vendorId: z.string().min(1),
  poId: z.string().min(1).optional(),
  productionId: z.string().min(1).optional(),
  // A safe admin summary of the off-system contact — never the
  // full message content.
  summary: z.string().min(1).max(500),
  evidenceRef: z.string().max(500).optional(),
  occurredAt: z.string().datetime().optional(),
});

const listQuerySchema = z.object({
  orderId: z.string().min(1).optional(),
  poId: z.string().min(1).optional(),
  productionId: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export class ProductionEventController {
  /**
   * POST /admin/production-events/vendor-communication
   * ADMIN records a manual log of an off-system vendor contact
   * (WhatsApp / email / phone / in person). The actor is the
   * authenticated admin — the body cannot name another actor.
   * Nothing is sent to the vendor; this is a record, not an
   * integration.
   */
  async recordVendorCommunication(request: FastifyRequest, reply: FastifyReply) {
    const user = await requireRoles(request, reply, "ADMIN");
    const body = recordCommunicationSchema.parse(request.body);
    const event = await recordVendorCommunication(
      prisma,
      { userId: user.userId, role: user.role },
      {
        channel: body.channel,
        vendorId: body.vendorId,
        poId: body.poId ?? null,
        productionId: body.productionId ?? null,
        summary: body.summary,
        evidenceRef: body.evidenceRef ?? null,
        occurredAt: body.occurredAt ? new Date(body.occurredAt) : null,
      },
    );
    return reply.send({ success: true, data: event });
  }

  /** GET /admin/production-events — ADMIN event listing by linkage. */
  async listForAdmin(request: FastifyRequest, reply: FastifyReply) {
    await requireRoles(request, reply, "ADMIN");
    const query = listQuerySchema.parse(request.query);
    const events = await listProductionEvents(prisma, {
      orderId: query.orderId,
      poId: query.poId,
      productionId: query.productionId,
      limit: query.limit,
    });
    return reply.send({ success: true, data: events });
  }

  /**
   * GET /production/:id/events — the assigned vendor (or ADMIN)
   * lists the events of ONE production run. Admin communication
   * logs are internal records and are excluded from the vendor
   * view; event payloads carry no financial keys by construction
   * (the event service refuses money-shaped metadata at write).
   */
  async listForProduction(request: FastifyRequest, reply: FastifyReply) {
    const productionId = (request.params as { id: string }).id;
    const user = await assertProductionOwnership(request, reply, productionId);
    const events = await listProductionEvents(prisma, {
      productionId,
      excludeCommunication: user.role !== "ADMIN",
      limit: 100,
    });
    return reply.send({ success: true, data: events });
  }
}

export const productionEventController = new ProductionEventController();
