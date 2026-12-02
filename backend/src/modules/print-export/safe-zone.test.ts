import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { checkTextSafeZone, rotatedHalfExtents } from './safe-zone';
import { generatePrintPdf } from './print-pdf.service';

const face = { w: 100, h: 60 };
const l = (rotation = 0) => ({ id: 'T1', faceId: 'top', rotation });

describe('safe zone (unit)', () => {
  it('passes a centred layer', () => {
    expect(checkTextSafeZone(l(), { x: 50, y: 30 }, { w: 40, h: 10 }, face, 3)).toBeNull();
  });
  it('flags a layer inside the margin with its clearance', () => {
    const f = checkTextSafeZone(l(), { x: 50, y: 30 }, { w: 96, h: 10 }, face, 3)!;
    expect(f.kind).toBe('inside_margin');
    expect(f.clearanceMm).toBe(2);
  });
  it('flags a layer past the edge as outside_face with negative clearance', () => {
    const f = checkTextSafeZone(l(), { x: 50, y: 30 }, { w: 110, h: 10 }, face, 3)!;
    expect(f.kind).toBe('outside_face');
    expect(f.clearanceMm).toBeLessThan(0);
  });
  it('rotation widens the vertical extent (90 degrees swaps w and h)', () => {
    const e = rotatedHalfExtents(40, 10, Math.PI / 2);
    expect(e.hx).toBeCloseTo(5, 5);
    expect(e.hy).toBeCloseTo(20, 5);
  });
  it('exact margin passes (>=)', () => {
    expect(checkTextSafeZone(l(), { x: 50, y: 30 }, { w: 94, h: 10 }, face, 3)).toBeNull();
  });
});

describe('safe zone in the export report', () => {
  const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, '../designs/fixtures/f42-artwork-review.json'), 'utf8'));
  const mk = (x: number, y: number) => ({
    ...fixture,
    layers: [{ id: 'edge', name: 'edge', type: 'text', faceId: 'top', visible: true, opacity: 1, blendMode: 'normal', position: { x, y }, rotation: 0, scale: { x: 1, y: 1 }, textProperties: { content: 'EDGE', fontFamily: 'Arial', fontSize: 16, fontWeight: 400, lineHeight: 1.2, letterSpacing: 0, align: 'center', color: '#000000' } }],
  });
  const NOW = new Date('2026-11-30T00:00:00Z');
  it('reports the assumption and no findings for centred text', async () => {
    const r = await generatePrintPdf(mk(100, 50), { jobId: 'SZ1', now: NOW });
    expect(r.report.safeZone.source).toBe('assumption');
    expect(r.report.safeZone.checked).toBe('text only');
    expect(r.report.safeZone.findings).toEqual([]);
  });
  it('warns for text at the face corner, with the layer and face named', async () => {
    const r = await generatePrintPdf(mk(2, 2), { jobId: 'SZ2', now: NOW });
    const f = r.report.safeZone.findings[0];
    expect(f.layerId).toBe('edge');
    expect(f.faceId).toBe('top');
    expect(r.report.warnings.some((w) => w.includes('edge') && w.includes('face top'))).toBe(true);
  });
  it('the margin is configurable', async () => {
    const r = await generatePrintPdf(mk(100, 50), { jobId: 'SZ3', now: NOW, options: { safeMarginMm: 500 } });
    expect(r.report.safeZone.marginMm).toBe(500);
    expect(r.report.safeZone.findings.length).toBe(1);
  });
});
