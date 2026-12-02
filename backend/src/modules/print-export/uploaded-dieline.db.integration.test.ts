import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import fs from 'fs';
import path from 'path';
import { prisma } from '../../lib/prisma';
import { httpErrorHandler } from '../../utils/http-error-handler';
import { jwtService } from '../auth/services/jwt.service';
import { dielinesRoutes } from '../dielines/dielines.routes';
import { getUploadedDielineForExport } from '../dielines/dielines.service';
import { generatePrintPdf } from './print-pdf.service';

// Admin upload -> map -> confirm over HTTP on a real (scratch) database, then the export reads the row.
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, '../designs/fixtures/f42-artwork-review.json'), 'utf8'));
const design = { ...fixture, layers: [], model: { ...fixture.model, type: 'shipping_box' } };
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="310mm" height="120mm" viewBox="0 0 310 120"><path d="M0 0H310V120H0Z" fill="none" stroke="#000"/></svg>');
const R = (faceId: string, rotation: number, x: number, y: number, w: number, h: number) => ({ faceId, kind: 'wall', rotation, mirror: 'none', x, y, w, h });
const PANELS = [R('top', 180, 0, 0, 115, 70), R('bottom', 0, 115, 0, 115, 70), R('front', 0, 0, 70, 115, 38), R('back', 0, 115, 70, 115, 38), R('left', 90, 230, 0, 38, 70), R('right', 270, 268, 0, 38, 70)];

describe('export reads the admin dieline row', () => {
  const app = Fastify();
  const tag = `dlx-${Date.now()}`;
  let admin: { id: string; email: string };
  const h = () => ({ authorization: 'Bearer ' + jwtService.generateAccessToken(admin.id, admin.email, 'ADMIN' as any) });
  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL || '');
    if (!['127.0.0.1', 'localhost'].includes(url.hostname) || process.env.NODE_ENV !== 'test') throw new Error('requires a local isolated test database');
    app.setErrorHandler(httpErrorHandler);
    await app.register(dielinesRoutes, { prefix: '/api' });
    await app.ready();
    const email = `${tag}@example.test`;
    admin = { id: (await prisma.user.create({ data: { email, passwordHash: 'x', role: 'ADMIN' } })).id, email };
    await prisma.dielineAsset.deleteMany({});
  });
  afterAll(async () => {
    await prisma.dielineAsset.deleteMany({});
    await prisma.auditLog.deleteMany({ where: { userId: admin.id } });
    await prisma.user.deleteMany({ where: { email: { startsWith: tag } } });
    await app.close();
  });

  it('no row: blocked as before. Pending row: still blocked. Confirmed row: exports. Edit or tamper: blocked again', async () => {
    expect(await getUploadedDielineForExport('shipping_box')).toBeNull();
    await expect(generatePrintPdf(design, { uploadedDieline: await getUploadedDielineForExport('shipping_box') })).rejects.toMatchObject({ code: 'EXPORT_BLOCKED_PANEL_MAP_PENDING' });

    expect((await app.inject({ method: 'POST', url: '/api/admin/dielines/shipping_box/upload', headers: h(), payload: { fileName: 'ship.svg', contentBase64: SVG.toString('base64') } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'PUT', url: '/api/admin/dielines/shipping_box/panel-map', headers: h(), payload: { panels: PANELS } })).statusCode).toBe(200);
    await expect(generatePrintPdf(design, { uploadedDieline: await getUploadedDielineForExport('shipping_box') })).rejects.toMatchObject({ code: 'EXPORT_BLOCKED_PANEL_MAP_PENDING', details: { uploadedDieline: 'dieline_pending' } });

    expect((await app.inject({ method: 'POST', url: '/api/admin/dielines/shipping_box/confirm', headers: h(), payload: {} })).statusCode).toBe(200);
    const ok = await generatePrintPdf(design, { uploadedDieline: await getUploadedDielineForExport('shipping_box'), jobId: 'PP-DB', now: new Date('2026-11-30T12:00:00Z') });
    expect(ok.report.dielineSource).toMatchObject({ fileName: 'ship.svg', kind: 'uploaded' });
    expect(Buffer.from(ok.pdf).subarray(0, 5).toString()).toBe('%PDF-');

    // edit the map -> pending -> blocked again
    await app.inject({ method: 'PUT', url: '/api/admin/dielines/shipping_box/panel-map', headers: h(), payload: { panels: PANELS } });
    await expect(generatePrintPdf(design, { uploadedDieline: await getUploadedDielineForExport('shipping_box') })).rejects.toMatchObject({ code: 'EXPORT_BLOCKED_PANEL_MAP_PENDING' });
    await app.inject({ method: 'POST', url: '/api/admin/dielines/shipping_box/confirm', headers: h(), payload: {} });
    expect((await generatePrintPdf(design, { uploadedDieline: await getUploadedDielineForExport('shipping_box') })).report.dielineSource).toBeDefined();

    // bytes changed behind the app's back (hash no longer matches) -> blocked
    await prisma.$executeRawUnsafe(`UPDATE dieline_assets SET "fileBytes" = '\\x41424344'::bytea WHERE "productType"='shipping_box'`);
    await expect(generatePrintPdf(design, { uploadedDieline: await getUploadedDielineForExport('shipping_box') })).rejects.toMatchObject({ details: { uploadedDieline: 'file_hash_mismatch' } });
  });
});
