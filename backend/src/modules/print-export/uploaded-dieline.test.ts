import { describe, expect, it } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createHash } from 'crypto';
import { spawnSync } from 'child_process';
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import { generatePrintPdf } from './print-pdf.service';
import { MAILER_PLACEMENTS } from './panel-map';
import { dielineFromMap, mapFaceProblems, placementsFromMap, resolveUploadedDieline, rotMatrix, type UploadedDielineExport } from './uploaded-dieline';
import { dielineLines } from './geometry';

const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, '../designs/fixtures/f42-artwork-review.json'), 'utf8'));
const NOW = new Date('2026-11-30T12:00:00Z');
const L = 115, W = 70, H = 38;
const hasGs = spawnSync('which', ['gs']).status === 0;

// Synthetic fixture dieline file (NOT a real dieline). The export only needs its bytes + hash.
const FILE = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="310mm" height="120mm" viewBox="0 0 310 120"><path d="M0 0H310V120H0Z" fill="none" stroke="#000"/></svg>');
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const REGIONS = [
  { faceId: 'top', kind: 'lid', rotation: 180, mirror: 'none', x: 0, y: 0, w: 115, h: 70 },
  { faceId: 'bottom', kind: 'bottom', rotation: 0, mirror: 'none', x: 115, y: 0, w: 115, h: 70 },
  { faceId: 'front', kind: 'wall', rotation: 0, mirror: 'horizontal', x: 0, y: 70, w: 115, h: 38 },
  { faceId: 'back', kind: 'wall', rotation: 0, mirror: 'none', x: 115, y: 70, w: 115, h: 38 },
  { faceId: 'left', kind: 'side', rotation: 90, mirror: 'none', x: 230, y: 0, w: 38, h: 70 },
  { faceId: 'right', kind: 'side', rotation: 270, mirror: 'none', x: 268, y: 0, w: 38, h: 70 },
] as const;
const ready = (o: Partial<UploadedDielineExport> = {}, type = 'shipping_box'): UploadedDielineExport => ({
  productType: type, status: 'READY', fileOk: true, mapConfirmed: true, fileName: 'fixture-DRAFT.svg', format: 'svg', fileSha256: sha(FILE), fileBytes: FILE,
  widthMm: 310, heightMm: 120, panels: REGIONS.map((r) => ({ ...r })) as any, ...o,
});
const design = (layers: any[], type = 'shipping_box') => ({ ...fixture, layers, model: { ...fixture.model, type } });
const size = (id: string) => (id === 'top' || id === 'bottom' ? { w: L, h: W } : id === 'left' || id === 'right' ? { w: W, h: H } : { w: L, h: H });
const palette: Record<string, [number, number, number]> = { top: [230, 25, 25], back: [25, 200, 25], bottom: [25, 25, 230], front: [230, 200, 25], left: [25, 200, 200], right: [200, 25, 200] };
// A small marker in the face's own top-left corner (15% in from both edges).
const marker = (fid: string) => { const s = size(fid); return { id: `m-${fid}`, name: fid, type: 'shape', faceId: fid, visible: true, locked: false, opacity: 1, blendMode: 'normal', rotation: 0, position: { x: s.w * 3 * 0.15, y: s.h * 3 * 0.15 }, scale: { x: 0.1, y: 0.1 }, shapeProperties: { shape: 'rect', fill: `rgb(${palette[fid].join(',')})`, stroke: '#000000', strokeWidth: 0 } }; };

describe('rotation/mirror convention', () => {
  it('rotMatrix reproduces the hand-derived mailer placements (same convention as the admin preview)', () => {
    const want: Record<string, number> = { top: 180, back: 0, bottom: 180, front: 180, right: 270, left: 90 };
    for (const pl of MAILER_PLACEMENTS) expect(rotMatrix(want[pl.faceId], 'none'), pl.faceId).toEqual(pl.rot);
  });
  it('mirror is applied before the rotation', () => {
    expect(rotMatrix(0, 'horizontal')).toEqual([-1, 0, 0, 1]);
    expect(rotMatrix(0, 'vertical')).toEqual([1, 0, 0, -1]);
    expect(rotMatrix(90, 'horizontal')).toEqual([0, -1, -1, 0]);
  });
});

describe('resolveUploadedDieline: only READY + valid + confirmed + intact + complete is usable', () => {
  it('accepts the confirmed fixture', () => { expect(resolveUploadedDieline(ready())).toMatchObject({ use: true }); });
  it('refuses every other state', () => {
    expect(resolveUploadedDieline(null)).toEqual({ use: false, reason: 'no_dieline' });
    expect(resolveUploadedDieline(ready({ status: 'DIELINE_PENDING' }))).toMatchObject({ use: false, reason: 'dieline_pending' });
    expect(resolveUploadedDieline(ready({ mapConfirmed: false }))).toMatchObject({ use: false, reason: 'map_not_confirmed' });
    expect(resolveUploadedDieline(ready({ fileOk: false }))).toMatchObject({ use: false });
    expect(resolveUploadedDieline(ready({ fileBytes: Buffer.from('tampered') }))).toEqual({ use: false, reason: 'file_hash_mismatch' });
    expect(resolveUploadedDieline(ready({ fileBytes: null }))).toEqual({ use: false, reason: 'file_missing' });
    expect(resolveUploadedDieline(ready({ panels: REGIONS.slice(0, 5) as any }))).toEqual({ use: false, reason: 'map_incomplete' });
  });
});

describe('dieline from the map', () => {
  const d = dielineFromMap(310, 120, ready().panels);
  it('one panel per face, folds only on shared edges, cuts elsewhere', () => {
    expect(d.panels).toHaveLength(6);
    const { fold, cut } = dielineLines(d);
    expect(fold.length).toBeGreaterThanOrEqual(5);
    expect(cut.length).toBeGreaterThan(0);
    const solo = dielineFromMap(100, 100, [ready().panels[0], { ...ready().panels[5], x: 200 }] as any);
    expect(dielineLines(solo).fold).toHaveLength(0);
  });
  it('mapFaceProblems: fits at the right rotation, flags a region that is too small', () => {
    expect(mapFaceProblems(ready().panels, size)).toEqual([]);
    expect(mapFaceProblems([{ ...ready().panels[4], rotation: 0 }] as any, size)[0]).toMatch(/left: the mapped region is 38 x 70/);
    expect(mapFaceProblems([{ ...ready().panels[0], w: 100 }] as any, size)).toHaveLength(1);
  });
  it('placements use the face id as panel id', () => { expect(placementsFromMap(ready().panels).map((p) => p.panelId)).toEqual(REGIONS.map((r) => r.faceId)); });
});

describe('print export with an uploaded dieline', () => {
  it('shipping_box: blocked without an uploaded dieline (unchanged), blocked when pending / unconfirmed / tampered, with the reason', async () => {
    const d = design([]);
    await expect(generatePrintPdf(d)).rejects.toMatchObject({ code: 'EXPORT_BLOCKED_PANEL_MAP_PENDING' });
    await expect(generatePrintPdf(d, { uploadedDieline: null })).rejects.toMatchObject({ code: 'EXPORT_BLOCKED_PANEL_MAP_PENDING' });
    await expect(generatePrintPdf(d, { uploadedDieline: ready({ status: 'DIELINE_PENDING' }) })).rejects.toMatchObject({ code: 'EXPORT_BLOCKED_PANEL_MAP_PENDING', details: { uploadedDieline: 'dieline_pending' } });
    await expect(generatePrintPdf(d, { uploadedDieline: ready({ mapConfirmed: false }) })).rejects.toMatchObject({ code: 'EXPORT_BLOCKED_PANEL_MAP_PENDING', details: { uploadedDieline: 'map_not_confirmed' } });
    await expect(generatePrintPdf(d, { uploadedDieline: ready({ fileBytes: Buffer.from('x') }) })).rejects.toMatchObject({ code: 'EXPORT_BLOCKED_PANEL_MAP_PENDING', details: { uploadedDieline: 'file_hash_mismatch' } });
  });
  it('an unsupported product stays blocked even if an uploaded row claims READY', async () => {
    await expect(generatePrintPdf(design([], 'pillow_box'), { uploadedDieline: ready({}, 'pillow_box') })).rejects.toMatchObject({ code: 'EXPORT_BLOCKED_DIELINE_PENDING' });
  });
  it('a uploaded dieline for another product is ignored', async () => {
    await expect(generatePrintPdf(design([]), { uploadedDieline: ready({}, 'pizza_box') })).rejects.toMatchObject({ code: 'EXPORT_BLOCKED_PANEL_MAP_PENDING' });
  });
  it('a map whose regions cannot hold the design faces is refused, not squeezed', async () => {
    const p = ready().panels.map((x) => (x.faceId === 'left' ? { ...x, rotation: 0 } : x));
    await expect(generatePrintPdf(design([]), { uploadedDieline: ready({ panels: p as any }) })).rejects.toMatchObject({ code: 'EXPORT_BLOCKED_MAP_SIZE_MISMATCH' });
  });
  it('mailer: a pending or absent upload leaves the built-in export byte-identical', async () => {
    const d = design([], 'mailer_box');
    const base = await generatePrintPdf(d, { jobId: 'PP-X', now: NOW });
    const pend = await generatePrintPdf(d, { jobId: 'PP-X', now: NOW, uploadedDieline: ready({ status: 'DIELINE_PENDING' }, 'mailer_box') });
    expect(Buffer.from(pend.pdf).equals(Buffer.from(base.pdf))).toBe(true);
    expect(base.report.dielineSource).toBeUndefined();
    expect(base.report.product.support).toBe('supported_by_assumption');
  });
  it('shipping_box with a READY upload exports a PDF whose report names the uploaded file and its limits', async () => {
    const r = await generatePrintPdf(design(Object.keys(palette).map(marker)), { jobId: 'PP-U1', now: NOW, uploadedDieline: ready() });
    expect(r.report.product).toMatchObject({ type: 'shipping_box', dielineType: 'uploaded', support: 'uploaded_dieline_confirmed' });
    expect(r.report.dielineSource).toMatchObject({ kind: 'uploaded', fileName: 'fixture-DRAFT.svg', sha256: sha(FILE), drawnLines: 'panel-map regions, not the uploaded drawing' });
    expect(r.reportText).toMatch(/Dieline source: uploaded file fixture-DRAFT\.svg/);
    expect(r.report.warnings.join(' ')).toMatch(/not copied from the uploaded drawing/);
    const doc = await PDFDocument.load(r.pdf);
    expect(doc.getPageCount()).toBe(1);
    expect(r.report.page.trimWidthMm).toBeCloseTo(306, 1); // union of the mapped regions
    expect(r.report.page.trimHeightMm).toBeCloseTo(108, 1);
    expect(r.report.faces.map((f) => f.faceId).sort()).toEqual(['back', 'bottom', 'front', 'left', 'right', 'top']);
  });
  it.skipIf(!hasGs)('rendered PDF (Ghostscript): each face marker lands in the corner of its own region that the map rotation/mirror predicts', async () => {
    const r = await generatePrintPdf(design(Object.keys(palette).map(marker)), { jobId: 'PP-U2', now: NOW, uploadedDieline: ready() });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppu-'));
    fs.writeFileSync(path.join(dir, 'a.pdf'), r.pdf);
    expect(spawnSync('gs', ['-q', '-dNOPAUSE', '-dBATCH', '-sDEVICE=png16m', '-r50', `-sOutputFile=${dir}/a.png`, `${dir}/a.pdf`]).status).toBe(0);
    if (process.env.KEEP_UPLOADED_RENDER) { fs.writeFileSync(process.env.KEEP_UPLOADED_RENDER + '.pdf', r.pdf); fs.copyFileSync(`${dir}/a.png`, process.env.KEEP_UPLOADED_RENDER + '.png'); }
    const { data, info } = await sharp(`${dir}/a.png`).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const px = (mmx: number, mmy: number) => { const x = Math.round(((mmx + 8) / 25.4) * 50), y = Math.round(((mmy + 8) / 25.4) * 50); const i = (y * info.width + x) * 3; return [data[i], data[i + 1], data[i + 2]]; };
    // hand-derived: where the face's top-left corner lands (fractions of the region, x then y)
    const corner: Record<string, [number, number]> = { top: [0.85, 0.85], bottom: [0.15, 0.15], front: [0.85, 0.15], back: [0.15, 0.15], left: [0.85, 0.15], right: [0.15, 0.85] };
    for (const reg of REGIONS) {
      const [fx, fy] = corner[reg.faceId];
      const got = px(reg.x + reg.w * fx, reg.y + reg.h * fy);
      const nearest = Object.entries(palette).map(([k, c]) => [k, Math.hypot(c[0] - got[0], c[1] - got[1], c[2] - got[2])] as const).sort((p, q) => p[1] - q[1])[0];
      expect(nearest[0], `marker of ${reg.faceId} at ${fx},${fy}`).toBe(reg.faceId);
    }
    // and not in the opposite corner (rules out "no rotation applied")
    const opp = px(REGIONS[0].x + REGIONS[0].w * 0.15, REGIONS[0].y + REGIONS[0].h * 0.15);
    expect(Math.hypot(opp[0] - 230, opp[1] - 25, opp[2] - 25)).toBeGreaterThan(100);
  });
});
