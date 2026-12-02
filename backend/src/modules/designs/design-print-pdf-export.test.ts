import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import Fastify from 'fastify';

const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/f42-artwork-review.json'), 'utf8'));
const mocks = vi.hoisted(() => ({
  design: null as any,
  owner: true,
  user: { userId: 'u1' } as any,
}));
vi.mock('../../lib/prisma', () => ({ prisma: { design: { findUnique: async () => mocks.design } } }));
vi.mock('../../lib/redis', () => ({ getRedisClient: () => null }));
vi.mock('../../services/file-upload/upload.service', () => ({ fileUploadService: {} }));
vi.mock('../../services/pre-press-checker/prepress.service', () => ({ prePressCheckService: { getPrePressResults: async () => null } }));
vi.mock('../../middleware/auth.middleware', () => ({
  isDesignOwner: async () => mocks.owner,
  authenticate: async (req: any, reply: any) => {
    if (!mocks.user) { reply.code(401).send({ success: false, error: 'Authentication required' }); throw new Error('unauthenticated'); }
    req.user = mocks.user;
  },
}));

import { designRoutes } from './design.routes';

async function app() {
  const f = Fastify();
  f.setErrorHandler((err, _req, reply) => { if (!reply.sent) reply.code((err as any).statusCode ?? 500).send({ error: err.message }); });
  await f.register(designRoutes);
  return f;
}
const baseDesign = (extra: any = {}) => ({ id: 'd1', lifecycleStatus: 'DRAFT', orderId: null, updatedAt: new Date(), designData: fixture, ...extra });

describe('POST /designs/:id/export/print-pdf', () => {
  beforeEach(() => { mocks.owner = true; mocks.user = { userId: 'u1' }; mocks.design = baseDesign(); });

  it('owner gets a PDF (base64) and the report; never cached', async () => {
    const f = await app();
    const res = await f.inject({ method: 'POST', url: '/designs/d1/export/print-pdf', payload: {} });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toMatch(/no-store/);
    const body = res.json();
    expect(body.success).toBe(true);
    expect(Buffer.from(body.data.pdfBase64, 'base64').subarray(0, 5).toString()).toBe('%PDF-');
    expect(body.data.report.color.accuracy).toBe('UNKNOWN');
    expect(body.data.reportText).toMatch(/PRINT EXPORT REPORT/);
    expect(body.data.report.lowDpiImages.map((i: any) => i.layerId)).toEqual(['review-image']);
  });

  it('non-owner is refused with the same 404 as a missing design and gets no file', async () => {
    mocks.owner = false;
    const f = await app();
    const res = await f.inject({ method: 'POST', url: '/designs/d1/export/print-pdf', payload: {} });
    expect(res.statusCode).toBe(404);
    expect(res.body).not.toMatch(/pdfBase64/);
  });

  it('unauthenticated is refused before anything else', async () => {
    mocks.user = null;
    const f = await app();
    const res = await f.inject({ method: 'POST', url: '/designs/d1/export/print-pdf', payload: {} });
    expect(res.statusCode).toBe(401);
  });

  it('dieline_pending product returns 422 with the clear message and code', async () => {
    mocks.design = baseDesign({ designData: { ...fixture, model: { ...fixture.model, type: 'pillow_box' } } });
    const f = await app();
    const res = await f.inject({ method: 'POST', url: '/designs/d1/export/print-pdf', payload: {} });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ success: false, code: 'EXPORT_BLOCKED_DIELINE_PENDING' });
    expect(res.json().error).toMatch(/dieline_pending/);
  });

  it('options are strict and bounded (bleed 0..10, no unknown keys)', async () => {
    const f = await app();
    expect((await f.inject({ method: 'POST', url: '/designs/d1/export/print-pdf', payload: { bleedMm: 50 } })).statusCode).toBeGreaterThanOrEqual(400);
    expect((await f.inject({ method: 'POST', url: '/designs/d1/export/print-pdf', payload: { evil: true } })).statusCode).toBeGreaterThanOrEqual(400);
    const ok = await f.inject({ method: 'POST', url: '/designs/d1/export/print-pdf', payload: { bleedMm: 4, cropMarks: false } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().data.report.page).toMatchObject({ bleedMm: 4, cropMarks: false });
  });

  it('a design in a non-exportable lifecycle state is refused', async () => {
    mocks.design = baseDesign({ lifecycleStatus: 'SUBMITTED' });
    const f = await app();
    const res = await f.inject({ method: 'POST', url: '/designs/d1/export/print-pdf', payload: {} });
    expect(res.statusCode).toBe(400);
  });
});
