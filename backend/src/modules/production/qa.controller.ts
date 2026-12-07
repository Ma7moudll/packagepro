import { FastifyRequest, FastifyReply } from "fastify";
import { z } from "zod";
import { qaService } from "./qa.service";
import { requireRoles } from "../../middleware/rbac";

/**
 * Mission Stage 5C — QA routes. Every write is ADMIN-gated at the
 * route AND in the service (UserRole has no QA role; a vendor can
 * never decide the quality of their own production). The actor is
 * always the authenticated user — the schemas below accept no
 * actor or role field, so a body cannot name one.
 */

const itemSchema = z.object({
  key: z.string().min(1),
  result: z.enum(["pass", "fail", "na"]).nullable().optional(),
  note: z.string().max(2000).nullable().optional(),
  evidenceRef: z.string().max(500).nullable().optional(),
});

const createInspectionSchema = z.object({
  items: z.array(itemSchema).max(50).optional(),
  notes: z.string().max(4000).nullable().optional(),
  evidenceRefs: z.array(z.string().max(500)).max(20).optional(),
});

const updateItemsSchema = z.object({
  items: z.array(itemSchema).min(1).max(50),
});

const decisionSchema = z.object({
  disposition: z.enum([
    "PASSED",
    "CONDITIONALLY_ACCEPTED",
    "REWORK_REQUIRED",
    "REJECTED",
  ]),
  reason: z.string().max(4000).nullable().optional(),
  conditions: z
    .array(
      z.object({
        text: z.string().min(1).max(2000),
        affectsDeliveredProduct: z.boolean(),
      }),
    )
    .max(20)
    .optional(),
  rework: z
    .object({
      affectedQuantity: z.number().int().min(0).nullable().optional(),
      affectedScope: z.string().max(2000).nullable().optional(),
      defectiveQuantity: z.number().int().min(0).nullable().optional(),
      requiredQuantity: z.number().int().min(0).nullable().optional(),
      defectType: z.string().max(120).nullable().optional(),
      requiredWork: z.string().max(4000).nullable().optional(),
      quantityUnit: z.string().max(40).nullable().optional(),
      proposedResponsibleParty: z.string().max(120).nullable().optional(),
    })
    .optional(),
  outcomeQuantities: z
    .object({
      acceptedQuantity: z.number().int().min(0).nullable().optional(),
      rejectedQuantity: z.number().int().min(0).nullable().optional(),
    })
    .optional(),
});

const customerApprovalSchema = z.object({
  conditionId: z.string().min(1),
  channel: z
    .enum([
      "admin_recorded_whatsapp",
      "admin_recorded_email",
      "admin_recorded_phone",
    ])
    .optional(),
  evidenceRef: z.string().max(500).nullable().optional(),
});

export class QAController {
  async createInspection(request: FastifyRequest, reply: FastifyReply) {
    const user = await requireRoles(request, reply, "ADMIN");
    const productionId = (request.params as { id: string }).id;
    const body = createInspectionSchema.parse(request.body ?? {});
    const inspection = await qaService.createInspection(
      productionId,
      {
        items: body.items,
        notes: body.notes ?? null,
        evidenceRefs: body.evidenceRefs,
      },
      { userId: user.userId, role: user.role },
    );
    return reply.send({ success: true, data: inspection });
  }

  async updateItems(request: FastifyRequest, reply: FastifyReply) {
    const user = await requireRoles(request, reply, "ADMIN");
    const inspectionId = (request.params as { inspectionId: string })
      .inspectionId;
    const body = updateItemsSchema.parse(request.body);
    const inspection = await qaService.updateInspectionItems(
      inspectionId,
      body.items,
      { userId: user.userId, role: user.role },
    );
    return reply.send({ success: true, data: inspection });
  }

  async submitInspection(request: FastifyRequest, reply: FastifyReply) {
    const user = await requireRoles(request, reply, "ADMIN");
    const inspectionId = (request.params as { inspectionId: string })
      .inspectionId;
    const inspection = await qaService.submitInspection(inspectionId, {
      userId: user.userId,
      role: user.role,
    });
    return reply.send({ success: true, data: inspection });
  }

  async recordDecision(request: FastifyRequest, reply: FastifyReply) {
    const user = await requireRoles(request, reply, "ADMIN");
    const inspectionId = (request.params as { inspectionId: string })
      .inspectionId;
    const body = decisionSchema.parse(request.body);
    const decision = await qaService.recordDecision(
      inspectionId,
      {
        disposition: body.disposition,
        reason: body.reason ?? null,
        conditions: body.conditions,
        rework: body.rework,
      },
      { userId: user.userId, role: user.role },
    );
    return reply.send({ success: true, data: decision });
  }

  async recordCustomerApproval(request: FastifyRequest, reply: FastifyReply) {
    // The order's own customer (portal path) or an ADMIN recording
    // an off-system approval with evidence. The service resolves
    // which path applies from the authenticated role alone.
    const user = await requireRoles(request, reply, "CUSTOMER", "ADMIN");
    const decisionId = (request.params as { decisionId: string }).decisionId;
    const body = customerApprovalSchema.parse(request.body);
    const approval = await qaService.recordCustomerApproval(
      decisionId,
      body.conditionId,
      { channel: body.channel, evidenceRef: body.evidenceRef ?? null },
      { userId: user.userId, role: user.role },
    );
    return reply.send({ success: true, data: approval });
  }

  async completeQA(request: FastifyRequest, reply: FastifyReply) {
    const user = await requireRoles(request, reply, "ADMIN");
    const productionId = (request.params as { id: string }).id;
    const result = await qaService.completeQA(productionId, {
      userId: user.userId,
      role: user.role,
    });
    return reply.send({ success: true, data: result });
  }

  async getQA(request: FastifyRequest, reply: FastifyReply) {
    const user = await requireRoles(
      request,
      reply,
      "ADMIN",
      "VENDOR",
      "CUSTOMER",
    );
    const productionId = (request.params as { id: string }).id;
    const data = await qaService.getQAForProduction(productionId, {
      userId: user.userId,
      role: user.role,
    });
    return reply.send({ success: true, data });
  }
}

export const qaController = new QAController();
