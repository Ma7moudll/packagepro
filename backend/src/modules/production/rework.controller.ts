import { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { requireRoles } from "../../middleware/rbac";
import { reworkService } from "./rework.service";
import { computeReworkMetrics } from "./rework-metrics.service";

/**
 * Mission Stage 5D — rework execution routes.
 *
 * The actor is resolved from the authenticated request only;
 * every schema below accepts business fields only — no actor,
 * no role, no vendor id for the caller (the reassign target is
 * the one vendor id a body may carry, and only an admin's body).
 *
 *   POST /production/rework/:reworkId/start     assigned vendor | ADMIN (mediated)
 *   POST /production/rework/:reworkId/complete  assigned vendor | ADMIN (mediated)
 *   POST /production/rework/:reworkId/reassign  ADMIN
 *   GET  /production/rework/:reworkId           assigned vendor | ADMIN
 *   GET  /production/:id/rework                 assigned vendor | ADMIN
 *   GET  /admin/production/rework-metrics       ADMIN
 *
 * There is deliberately NO close route: a rework closes only
 * through a re-inspection decision (qa.controller's decision
 * route), and there is no delete route at all — history is
 * append-only.
 *
 * Phase 4.1.1: errors propagate to the global httpErrorHandler,
 * exactly as in the sibling controllers (qa.controller,
 * production-event.controller) — the previous revision imported
 * a per-controller error helper from a module that does not
 * exist, which prevented the backend from booting at all, and
 * called requireRoles without await, handing the services a
 * pending Promise instead of the resolved user.
 */

const completeSchema = z.object({
  reworkedQuantity: z.number().int().min(0),
  evidenceRef: z.string().max(2000).nullable().optional(),
  overRequiredJustification: z.string().max(2000).nullable().optional(),
});

const reassignSchema = z.object({
  vendorId: z.string().min(1),
  reason: z.string().min(1).max(2000),
});

export const reworkController = {
  async startRework(request: FastifyRequest, reply: FastifyReply) {
    const user = await requireRoles(request, reply, "VENDOR", "ADMIN");
    const { reworkId } = request.params as { reworkId: string };
    const record = await reworkService.startRework(reworkId, user);
    return reply.send({ success: true, data: record });
  },

  async completeRework(request: FastifyRequest, reply: FastifyReply) {
    const user = await requireRoles(request, reply, "VENDOR", "ADMIN");
    const { reworkId } = request.params as { reworkId: string };
    const input = completeSchema.parse(request.body ?? {});
    const record = await reworkService.completeRework(reworkId, input, user);
    return reply.send({ success: true, data: record });
  },

  async reassignRework(request: FastifyRequest, reply: FastifyReply) {
    const user = await requireRoles(request, reply, "ADMIN");
    const { reworkId } = request.params as { reworkId: string };
    const input = reassignSchema.parse(request.body ?? {});
    const record = await reworkService.reassignRework(reworkId, input, user);
    return reply.send({ success: true, data: record });
  },

  async getRework(request: FastifyRequest, reply: FastifyReply) {
    const user = await requireRoles(request, reply, "VENDOR", "ADMIN");
    const { reworkId } = request.params as { reworkId: string };
    const record = await reworkService.getRework(reworkId, user);
    return reply.send({ success: true, data: record });
  },

  async listForProduction(request: FastifyRequest, reply: FastifyReply) {
    const user = await requireRoles(request, reply, "VENDOR", "ADMIN");
    const { id } = request.params as { id: string };
    const records = await reworkService.listForProduction(id, user);
    return reply.send({ success: true, data: records });
  },

  async getMetrics(request: FastifyRequest, reply: FastifyReply) {
    await requireRoles(request, reply, "ADMIN");
    const query = request.query as { vendorId?: string };
    const metrics = await computeReworkMetrics(undefined, {
      vendorId: query.vendorId,
    });
    return reply.send({ success: true, data: metrics });
  },
};
