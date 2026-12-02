import { FastifyInstance } from 'fastify';
import { dielinesController as c } from './dielines.controller';

// Admin dieline management. Upload is JSON (base64) so no multipart dependency is needed;
// the body limit is raised above the default for this route only (5 MB file = ~6.7 MB base64).
export async function dielinesRoutes(fastify: FastifyInstance) {
  fastify.get('/admin/dielines', async (rq, rp) => c.list(rq, rp));
  fastify.get('/admin/dielines/:productType', async (rq, rp) => c.get(rq, rp));
  fastify.post('/admin/dielines/:productType/upload', { bodyLimit: 8 * 1024 * 1024 }, async (rq, rp) => c.upload(rq, rp));
  fastify.put('/admin/dielines/:productType/panel-map', async (rq, rp) => c.saveMap(rq, rp));
  fastify.post('/admin/dielines/:productType/confirm', async (rq, rp) => c.confirm(rq, rp));
  fastify.get('/admin/dielines/:productType/preview', async (rq, rp) => c.preview(rq, rp));
}
