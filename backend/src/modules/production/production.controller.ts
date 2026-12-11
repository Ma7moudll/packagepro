import { FastifyRequest, FastifyReply } from "fastify";
import { productionService } from "./production.service";
import {
  assertProductionOwnership,
  requireVendorProfile,
} from "../../middleware/rbac";
import { AuthorizationError } from "../../utils/errors";
import { prisma } from "../../lib/prisma";
import { z } from "zod";
import { projectPOForVendor } from "../purchase-orders/po-vendor-view";
import { projectVendorProfileForPortal } from "../vendors/vendor-view";
import { requireAdmin } from "../../middleware/rbac";
import { getAdminOrderProduction } from "./admin-production-projection";

/**
 * The production service returns rows whose embedded purchase order
 * (with its full order) and vendor row are raw. A vendor caller gets
 * the established portal projections for both embedded rows; ADMIN
 * keeps the full payload.
 */
function projectProductionForCaller(
  production: Record<string, any>,
  role: string,
): Record<string, any> {
  if (!production || role === "ADMIN") return production;
  const projected: Record<string, any> = { ...production };
  if (production.purchaseOrder) {
    projected.purchaseOrder = projectPOForVendor(production.purchaseOrder);
  }
  if (production.vendor) {
    projected.vendor = projectVendorProfileForPortal(production.vendor);
  }
  return projected;
}

const updateProgressSchema = z.object({
  progressPercent: z.number().int().min(0).max(100),
  notes: z.string().max(2000).optional(),
});

export class ProductionController {
  /** Phase E-3a: admin read-only production visibility for one order. */
  async getAdminOrderProduction(request: FastifyRequest, reply: FastifyReply) {
    await requireAdmin(request, reply);
    const orderId = (request.params as { id: string }).id;
    const data = await getAdminOrderProduction(orderId);
    return reply.send({ success: true, data });
  }

  async startProduction(request: FastifyRequest, reply: FastifyReply) {
    // Only the vendor assigned to the PO (or ADMIN) may start production.
    const { user, vendor } = await requireVendorProfile(request, reply);
    const poId = (request.params as { poId: string }).poId;

    if (user.role !== "ADMIN") {
      const po = await prisma.purchaseOrder.findUnique({
        where: { id: poId },
        select: { vendorId: true },
      });
      if (po && po.vendorId !== vendor.id) {
        throw new AuthorizationError(
          "You do not have access to this purchase order",
        );
      }
    }

    const production = await productionService.startProduction(poId, {
      userId: user.userId,
      role: user.role,
    });

    return reply.send({
      success: true,
      data: projectProductionForCaller(production, user.role),
    });
  }

  async updateProgress(request: FastifyRequest, reply: FastifyReply) {
    const productionId = (request.params as { id: string }).id;
    const user = await assertProductionOwnership(request, reply, productionId);
    const body = updateProgressSchema.parse(request.body);
    const production = await productionService.updateProgress(
      productionId,
      body.progressPercent,
      body.notes,
      { userId: user.userId, role: user.role },
    );

    return reply.send({
      success: true,
      data: projectProductionForCaller(production, user.role),
    });
  }

  async getProduction(request: FastifyRequest, reply: FastifyReply) {
    const productionId = (request.params as { id: string }).id;
    const user = await assertProductionOwnership(request, reply, productionId);
    const production = await productionService.getProduction(productionId);

    return reply.send({
      success: true,
      data: projectProductionForCaller(production, user.role),
    });
  }
}

export const productionController = new ProductionController();
