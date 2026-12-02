import { createHash } from 'crypto';
import type { Dieline, FoldLine, Panel } from '../../lib/dieline-gen';
import type { FacePlacement } from './panel-map';
import { uploadedDielineGate, type PanelMapEntry } from '../../services/dielines/dieline-map';

/**
 * Print export from an UPLOADED dieline (admin dieline management). The export uses the confirmed
 * panel map: each editor face goes into its mapped region with the mapped rotation/mirror.
 * What is NOT done: the uploaded drawing itself is not copied into the PDF. The cut and fold lines in
 * the PDF are derived from the mapped regions (free edges = cut, shared edges = fold), and the report
 * says so. Nothing here is a production claim.
 */
export interface UploadedDielineExport {
  productType: string;
  status: 'DIELINE_PENDING' | 'READY';
  fileOk: boolean;
  mapConfirmed: boolean;
  fileName: string;
  format: string;
  /** sha256 stored at upload. */
  fileSha256: string;
  /** The stored bytes, to re-check the hash at export time. Omit only in unit tests of other parts. */
  fileBytes: Uint8Array | null;
  widthMm: number;
  heightMm: number;
  panels: PanelEntryLike[];
}
export type PanelEntryLike = PanelMapEntry;

export type UploadedResolution =
  | { use: true; source: { kind: 'uploaded'; fileName: string; format: string; sha256: string; widthMm: number; heightMm: number } }
  | { use: false; reason: string };

/** Decide whether an uploaded dieline may drive the export. Anything short of READY + confirmed + intact is "no". */
export function resolveUploadedDieline(u: UploadedDielineExport | null | undefined): UploadedResolution {
  if (!u) return { use: false, reason: 'no_dieline' };
  const gate = uploadedDielineGate({ status: u.status, fileOk: u.fileOk, mapConfirmed: u.mapConfirmed });
  if (gate.export === 'locked') return { use: false, reason: gate.reason };
  if (!u.fileBytes) return { use: false, reason: 'file_missing' };
  const actual = createHash('sha256').update(u.fileBytes).digest('hex');
  if (actual !== u.fileSha256) return { use: false, reason: 'file_hash_mismatch' };
  if (u.panels.length !== 6) return { use: false, reason: 'map_incomplete' };
  return { use: true, source: { kind: 'uploaded', fileName: u.fileName, format: u.format, sha256: u.fileSha256, widthMm: u.widthMm, heightMm: u.heightMm } };
}

/** Face-local -> blank matrix part [a b c d]: rotate clockwise (y down) after mirroring. Same convention as the admin preview. */
export function rotMatrix(rotation: number, mirror: 'none' | 'horizontal' | 'vertical'): [number, number, number, number] {
  const k: Record<number, [number, number]> = { 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] };
  const [cos, sin] = k[rotation] ?? [1, 0];
  const sx = mirror === 'horizontal' ? -1 : 1, sy = mirror === 'vertical' ? -1 : 1;
  const z = (n: number) => (n === 0 ? 0 : n); // no -0
  return [z(cos * sx), z(sin * sx), z(-sin * sy), z(cos * sy)];
}

export function placementsFromMap(panels: PanelEntryLike[]): FacePlacement[] {
  return panels.map((p) => ({ faceId: p.faceId, panelId: p.faceId, rot: rotMatrix(p.rotation, p.mirror), why: `admin panel map: rotation ${p.rotation}, mirror ${p.mirror}` }));
}

const rect = (p: PanelEntryLike) => [{ x: p.x, y: p.y }, { x: p.x + p.w, y: p.y }, { x: p.x + p.w, y: p.y + p.h }, { x: p.x, y: p.y + p.h }];

/** Dieline made of the mapped regions. Shared edges become fold lines. */
export function dielineFromMap(widthMm: number, heightMm: number, panels: PanelEntryLike[]): Dieline {
  const out: Panel[] = panels.map((p) => ({
    id: p.faceId, name: p.faceId, kind: 'panel', polygon: rect(p), width: p.w, height: p.h,
    labelAt: { x: p.x + p.w / 2, y: p.y + p.h / 2 }, dimsLabel: `${p.w} x ${p.h}`,
  }));
  const folds: FoldLine[] = [];
  const E = 0.01;
  for (let i = 0; i < panels.length; i++) for (let j = i + 1; j < panels.length; j++) {
    const a = panels[i], b = panels[j];
    const between: [string, string] = [a.faceId, b.faceId];
    const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (Math.abs(a.x + a.w - b.x) < E && oy > E) { const y0 = Math.max(a.y, b.y); folds.push({ from: { x: b.x, y: y0 }, to: { x: b.x, y: y0 + oy }, crease: 'valley', between }); }
    else if (Math.abs(b.x + b.w - a.x) < E && oy > E) { const y0 = Math.max(a.y, b.y); folds.push({ from: { x: a.x, y: y0 }, to: { x: a.x, y: y0 + oy }, crease: 'valley', between }); }
    else if (Math.abs(a.y + a.h - b.y) < E && ox > E) { const x0 = Math.max(a.x, b.x); folds.push({ from: { x: x0, y: b.y }, to: { x: x0 + ox, y: b.y }, crease: 'valley', between }); }
    else if (Math.abs(b.y + b.h - a.y) < E && ox > E) { const x0 = Math.max(a.x, b.x); folds.push({ from: { x: x0, y: a.y }, to: { x: x0 + ox, y: a.y }, crease: 'valley', between }); }
  }
  return {
    type: 'flat', spec: { length: 0, width: 0, height: 0, thickness: 0 },
    options: { bleed: 3, slotGap: 3, meetGap: 2, glueWidth: 15, vents: false, tuckStyle: 'straight' } as Dieline['options'],
    panels: out, folds, features: [], blankWidth: widthMm, blankHeight: heightMm,
    styleNote: 'Derived from the admin panel map (mapped regions only), not from the uploaded drawing.',
  };
}

/** The mapped region must hold the face: width/height swap for 90/270. Returns problems, empty = fits. */
export function mapFaceProblems(panels: PanelEntryLike[], faceSize: (faceId: string) => { w: number; h: number }, tolMm = 0.5): string[] {
  const out: string[] = [];
  for (const p of panels) {
    const s = faceSize(p.faceId);
    const swap = p.rotation === 90 || p.rotation === 270;
    const needW = swap ? s.h : s.w, needH = swap ? s.w : s.h;
    if (p.w + tolMm < needW || p.h + tolMm < needH) {
      out.push(`${p.faceId}: the mapped region is ${p.w} x ${p.h} mm but the face needs ${needW.toFixed(1)} x ${needH.toFixed(1)} mm at rotation ${p.rotation}`);
    }
  }
  return out;
}
