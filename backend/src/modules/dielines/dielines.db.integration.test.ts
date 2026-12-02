import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import { prisma } from '../../lib/prisma';
import { httpErrorHandler } from '../../utils/http-error-handler';
import { jwtService } from '../auth/services/jwt.service';
import { dielinesRoutes } from './dielines.routes';
import { FACE_IDS } from '../../services/dielines/dieline-map';

// Real Fastify + auth + JWT + Postgres. Fixture files are synthetic, not real dielines.
const SVG = (w = 420) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="300mm" viewBox="0 0 ${w} 300"><path d="M0 0L${w} 0L${w} 300Z" fill="none" stroke="#000"/></svg>`);
const b64 = (b: Buffer) => b.toString('base64');
const FULL = FACE_IDS.map((f, i) => ({ faceId: f, kind: 'wall', rotation: 0, mirror: 'none', x: i * 60, y: 0, w: 50, h: 50 }));

describe('dieline admin over HTTP on a real database', () => {
  const app = Fastify();
  const tag = `dieline-${Date.now()}`;
  const users: Record<string, { id: string; email: string }> = {};
  const auth = (role: string) => ({ authorization: 'Bearer ' + jwtService.generateAccessToken(users[role].id, users[role].email, role as any) });

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL || '');
    if (!['127.0.0.1', 'localhost'].includes(url.hostname) || process.env.NODE_ENV !== 'test') throw new Error('requires a local isolated test database');
    app.setErrorHandler(httpErrorHandler);
    await app.register(dielinesRoutes, { prefix: '/api' });
    await app.ready();
    for (const role of ['ADMIN', 'CUSTOMER'] as const) {
      const email = `${tag}-${role.toLowerCase()}@example.test`;
      users[role] = { id: (await prisma.user.create({ data: { email, passwordHash: 'x', role } })).id, email };
    }
  });
  afterAll(async () => {
    await prisma.dielineAsset.deleteMany({});
    await prisma.auditLog.deleteMany({ where: { userId: { in: Object.values(users).map((u) => u.id) } } });
    await prisma.user.deleteMany({ where: { email: { startsWith: tag } } });
    await app.close();
  });

  const up = (p: string, name: string, body: Buffer, role = 'ADMIN') => app.inject({ method: 'POST', url: `/api/admin/dielines/${p}/upload`, headers: auth(role), payload: { fileName: name, contentBase64: b64(body) } });
  const get = async (p: string) => (await app.inject({ method: 'GET', url: `/api/admin/dielines/${p}`, headers: auth('ADMIN') })).json().data;

  it('starts empty: all five products pending with export locked, no rows', async () => {
    expect(await prisma.dielineAsset.count()).toBe(0);
    const res = await app.inject({ method: 'GET', url: '/api/admin/dielines', headers: auth('ADMIN') });
    const list = res.json().data;
    expect(list.map((d: any) => d.productType)).toEqual(['mailer_box', 'shipping_box', 'pizza_box', 'folding_carton', 'rigid_box']);
    expect(list.every((d: any) => d.status === 'DIELINE_PENDING' && d.exportGate.export === 'locked' && !d.hasDieline)).toBe(true);
  });

  it('is admin only: 401 without a token, 403 for a customer, on every route', async () => {
    const routes: Array<[string, string, any?]> = [['GET', '/api/admin/dielines'], ['GET', '/api/admin/dielines/mailer_box'], ['POST', '/api/admin/dielines/mailer_box/upload', { fileName: 'a.svg', contentBase64: b64(SVG()) }], ['PUT', '/api/admin/dielines/mailer_box/panel-map', { panels: [] }], ['POST', '/api/admin/dielines/mailer_box/confirm', {}], ['GET', '/api/admin/dielines/mailer_box/preview']];
    for (const [method, url, payload] of routes) {
      expect((await app.inject({ method: method as any, url, payload })).statusCode, `${method} ${url} anon`).toBe(401);
      expect((await app.inject({ method: method as any, url, payload, headers: auth('CUSTOMER') })).statusCode, `${method} ${url} customer`).toBe(403);
    }
    expect(await prisma.dielineAsset.count()).toBe(0);
  });

  it('rejects invalid files with 400 and stores nothing', async () => {
    const raster = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="420mm" height="300mm"><image href="data:image/png;base64,AAAA"/></svg>');
    expect((await up('mailer_box', 'a.svg', raster)).statusCode).toBe(400);
    expect((await up('mailer_box', 'a.svg', Buffer.from('<svg width="420px" height="300px"><path d="M0 0L1 1"/></svg>'))).statusCode).toBe(400);
    expect((await up('mailer_box', 'a.png', SVG())).statusCode).toBe(400);
    expect((await up('mailer_box', 'a.svg', SVG(5))).statusCode).toBe(400);
    expect((await up('hat_box', 'a.svg', SVG())).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/api/admin/dielines/mailer_box/upload', headers: auth('ADMIN'), payload: { fileName: 'a.svg', contentBase64: '***' } })).statusCode).toBe(400);
    expect(await prisma.dielineAsset.count()).toBe(0);
  });

  it('upload -> pending, locked; partial map saves; confirm refuses until the map is complete; then READY', async () => {
    const r = await up('mailer_box', 'mailer.svg', SVG());
    expect(r.statusCode).toBe(200);
    expect(r.json().data).toMatchObject({ status: 'DIELINE_PENDING', widthMm: 420, heightMm: 300, mapConfirmed: false, exportGate: { export: 'locked', reason: 'dieline_pending' } });

    expect((await app.inject({ method: 'POST', url: '/api/admin/dielines/mailer_box/confirm', headers: auth('ADMIN'), payload: {} })).statusCode).toBe(400); // no map yet
    const partial = await app.inject({ method: 'PUT', url: '/api/admin/dielines/mailer_box/panel-map', headers: auth('ADMIN'), payload: { panels: FULL.slice(0, 3) } });
    expect(partial.statusCode).toBe(200);
    const c1 = await app.inject({ method: 'POST', url: '/api/admin/dielines/mailer_box/confirm', headers: auth('ADMIN'), payload: {} });
    expect(c1.statusCode).toBe(400);
    expect(c1.json().error?.message ?? c1.body).toMatch(/incomplete/i);
    expect((await get('mailer_box')).status).toBe('DIELINE_PENDING');

    expect((await app.inject({ method: 'PUT', url: '/api/admin/dielines/mailer_box/panel-map', headers: auth('ADMIN'), payload: { panels: [...FULL.slice(0, 5), { ...FULL[5], x: 10 }] } })).statusCode).toBe(400); // overlap
    expect((await app.inject({ method: 'PUT', url: '/api/admin/dielines/mailer_box/panel-map', headers: auth('ADMIN'), payload: { panels: FULL } })).statusCode).toBe(200);
    expect((await get('mailer_box')).exportGate).toEqual({ export: 'locked', reason: 'dieline_pending' });
    const ok = await app.inject({ method: 'POST', url: '/api/admin/dielines/mailer_box/confirm', headers: auth('ADMIN'), payload: {} });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().data).toMatchObject({ status: 'READY', mapConfirmed: true, mapComplete: true, exportGate: { export: 'unlocked_for_uploaded_dieline' } });
  });

  it('editing the map or uploading a new file drops READY back to pending and locks export', async () => {
    await app.inject({ method: 'PUT', url: '/api/admin/dielines/mailer_box/panel-map', headers: auth('ADMIN'), payload: { panels: FULL.map((p) => ({ ...p, rotation: 90 })) } });
    expect(await get('mailer_box')).toMatchObject({ status: 'DIELINE_PENDING', mapConfirmed: false, exportGate: { export: 'locked' } });
    await app.inject({ method: 'POST', url: '/api/admin/dielines/mailer_box/confirm', headers: auth('ADMIN'), payload: {} });
    expect((await get('mailer_box')).status).toBe('READY');
    await up('mailer_box', 'mailer2.svg', SVG(430));
    const d = await get('mailer_box');
    expect(d).toMatchObject({ status: 'DIELINE_PENDING', mapConfirmed: false, panels: [], widthMm: 430 });
    expect(d.exportGate.export).toBe('locked');
  });

  it('the database itself refuses READY without a confirmed map', async () => {
    await expect(prisma.dielineAsset.update({ where: { productType: 'mailer_box' }, data: { status: 'READY' } })).rejects.toThrow();
    await expect(prisma.$executeRawUnsafe(`UPDATE dieline_assets SET "productType"='hat_box' WHERE "productType"='mailer_box'`)).rejects.toThrow();
  });

  it('preview returns an SVG with the map and (for SVG files) the uploaded file as underlay; audit rows exist', async () => {
    await app.inject({ method: 'PUT', url: '/api/admin/dielines/mailer_box/panel-map', headers: auth('ADMIN'), payload: { panels: FULL } });
    const res = await app.inject({ method: 'GET', url: '/api/admin/dielines/mailer_box/preview', headers: auth('ADMIN') });
    const svg: string = res.json().data.svg;
    expect(svg.match(/<rect x=/g)!.length).toBe(6);
    expect(svg).toContain('data:image/svg+xml;base64,');
    expect((await app.inject({ method: 'GET', url: '/api/admin/dielines/pizza_box/preview', headers: auth('ADMIN') })).statusCode).toBe(404);
    const actions = (await prisma.auditLog.findMany({ where: { userId: users.ADMIN.id, resource: 'dieline:mailer_box' } })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['DIELINE_UPLOADED', 'DIELINE_MAP_SAVED', 'DIELINE_CONFIRMED']));
  });
});
