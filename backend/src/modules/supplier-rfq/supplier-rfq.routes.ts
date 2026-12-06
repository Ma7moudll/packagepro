import { FastifyPluginAsync } from 'fastify';
import { supplierRfqController } from './supplier-rfq.controller';
import { authenticate } from '../../middleware/auth.middleware';
import { requireAdmin, requireRoles } from '../../middleware/rbac';

/**
 * Mission Stage 3 (roadmap step 3): the supplier RFQ routes.
 * Admin routes are ADMIN-gated like the rest of the operations
 * console. Vendor routes require an authenticated VENDOR — an
 * admin does NOT act as a vendor here (no vendorId impersonation
 * of the requireVendorProfile kind): responding to an RFQ is
 * the invited vendor's own act, resolved from their userId.
 */
export const supplierRfqRoutes: FastifyPluginAsync = async (fastify) => {
  // Admin: open, review, compare, decide, close.
  fastify.post('/admin/supplier-rfqs', async (request, reply) => {
    await requireAdmin(request, reply);
    return supplierRfqController.create(request, reply);
  });

  fastify.get('/admin/supplier-rfqs', async (request, reply) => {
    await requireAdmin(request, reply);
    return supplierRfqController.listAdmin(request, reply);
  });

  fastify.get('/admin/supplier-rfqs/:id', async (request, reply) => {
    await requireAdmin(request, reply);
    return supplierRfqController.getAdmin(request, reply);
  });

  fastify.post('/admin/supplier-rfqs/:id/responses/:responseId/approve', async (request, reply) => {
    await requireAdmin(request, reply);
    return supplierRfqController.approve(request, reply);
  });

  fastify.post('/admin/supplier-rfqs/:id/responses/:responseId/reject', async (request, reply) => {
    await requireAdmin(request, reply);
    return supplierRfqController.reject(request, reply);
  });

  fastify.post('/admin/supplier-rfqs/:id/close', async (request, reply) => {
    await requireAdmin(request, reply);
    return supplierRfqController.close(request, reply);
  });

  // Vendor: own invitations and own response only.
  fastify.get('/vendors/rfqs', async (request, reply) => {
    await authenticate(request, reply);
    await requireRoles(request, reply, 'VENDOR');
    return supplierRfqController.listMine(request, reply);
  });

  fastify.get('/vendors/rfqs/:id', async (request, reply) => {
    await authenticate(request, reply);
    await requireRoles(request, reply, 'VENDOR');
    return supplierRfqController.getMine(request, reply);
  });

  fastify.post('/vendors/rfqs/:id/respond', async (request, reply) => {
    await authenticate(request, reply);
    await requireRoles(request, reply, 'VENDOR');
    return supplierRfqController.respond(request, reply);
  });

  fastify.post('/vendors/rfqs/:id/decline', async (request, reply) => {
    await authenticate(request, reply);
    await requireRoles(request, reply, 'VENDOR');
    return supplierRfqController.decline(request, reply);
  });
};
