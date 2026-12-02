import { FastifyRequest, FastifyReply } from 'fastify';
import { authenticate, AuthenticatedRequest } from '../../middleware/auth.middleware';
import { requireAdmin } from '../../middleware/rbac';
import { confirmPanelMap, getDieline, getPreview, listDielines, savePanelMap, uploadDieline } from './dielines.service';

async function admin(request: FastifyRequest, reply: FastifyReply) {
  await authenticate(request, reply);
  await requireAdmin(request, reply);
  return (request as AuthenticatedRequest).user.userId;
}
const prod = (r: FastifyRequest) => (r.params as { productType?: string }).productType;

export const dielinesController = {
  async list(request: FastifyRequest, reply: FastifyReply) { await admin(request, reply); return reply.send({ success: true, data: await listDielines() }); },
  async get(request: FastifyRequest, reply: FastifyReply) { await admin(request, reply); return reply.send({ success: true, data: await getDieline(prod(request)) }); },
  async upload(request: FastifyRequest, reply: FastifyReply) { const u = await admin(request, reply); return reply.send({ success: true, data: await uploadDieline(u, prod(request), (request.body ?? {}) as any) }); },
  async saveMap(request: FastifyRequest, reply: FastifyReply) { const u = await admin(request, reply); return reply.send({ success: true, data: await savePanelMap(u, prod(request), ((request.body ?? {}) as any).panels) }); },
  async confirm(request: FastifyRequest, reply: FastifyReply) { const u = await admin(request, reply); return reply.send({ success: true, data: await confirmPanelMap(u, prod(request)) }); },
  async preview(request: FastifyRequest, reply: FastifyReply) { await admin(request, reply); return reply.send({ success: true, data: await getPreview(prod(request)) }); },
};
