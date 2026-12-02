import type { Dieline, Panel, Pt } from '../../lib/dieline-gen';

export const EPS = 1e-6;
export interface Seg { a: Pt; b: Pt }
export interface Bbox { minX: number; minY: number; maxX: number; maxY: number }

export function polyBbox(poly: Pt[]): Bbox {
  const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}
export function dielineBbox(d: Dieline): Bbox {
  const all = d.panels.flatMap((p) => p.polygon);
  return polyBbox(all);
}
export function pointInPoly(pt: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
export function isRect(p: Panel): boolean {
  if (p.polygon.length !== 4) return false;
  const b = polyBbox(p.polygon);
  return p.polygon.every((q) => (Math.abs(q.x - b.minX) < EPS || Math.abs(q.x - b.maxX) < EPS) && (Math.abs(q.y - b.minY) < EPS || Math.abs(q.y - b.maxY) < EPS));
}

/** Parameter interval [t0,t1] of seg `s` covered by collinear segment `f`, or null. */
function coverage(s: Seg, f: Seg): [number, number] | null {
  const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 < EPS) return null;
  const cross = (p: Pt) => ((p.x - s.a.x) * dy - (p.y - s.a.y) * dx) / Math.sqrt(len2);
  if (Math.abs(cross(f.a)) > 1e-4 || Math.abs(cross(f.b)) > 1e-4) return null;
  const t = (p: Pt) => ((p.x - s.a.x) * dx + (p.y - s.a.y) * dy) / len2;
  const t0 = Math.max(0, Math.min(t(f.a), t(f.b))), t1 = Math.min(1, Math.max(t(f.a), t(f.b)));
  return t1 - t0 > 1e-6 ? [t0, t1] : null;
}

export function subtractCovered(s: Seg, covers: Seg[]): Seg[] {
  const ivs = covers.map((f) => coverage(s, f)).filter((x): x is [number, number] => !!x).sort((p, q) => p[0] - q[0]);
  const out: Seg[] = [];
  let t = 0;
  const at = (u: number): Pt => ({ x: s.a.x + (s.b.x - s.a.x) * u, y: s.a.y + (s.b.y - s.a.y) * u });
  for (const [a, b] of ivs) {
    if (a > t + 1e-6) out.push({ a: at(t), b: at(a) });
    t = Math.max(t, b);
  }
  if (t < 1 - 1e-6) out.push({ a: at(t), b: at(1) });
  return out;
}

const key = (s: Seg) => {
  const f = (p: Pt) => `${p.x.toFixed(4)},${p.y.toFixed(4)}`;
  const [u, v] = [f(s.a), f(s.b)].sort();
  return `${u}|${v}`;
};

/** Cut = panel edges not lying on a fold line, de-duplicated. Fold = the dieline's fold lines. */
export function dielineLines(d: Dieline): { cut: Seg[]; fold: Seg[] } {
  const fold: Seg[] = d.folds.map((f) => ({ a: f.from, b: f.to }));
  const seen = new Set<string>();
  const cut: Seg[] = [];
  for (const p of d.panels) {
    const n = p.polygon.length;
    for (let i = 0; i < n; i++) {
      const s = { a: p.polygon[i], b: p.polygon[(i + 1) % n] };
      for (const piece of subtractCovered(s, fold)) {
        const k = key(piece);
        if (!seen.has(k)) { seen.add(k); cut.push(piece); }
      }
    }
  }
  return { cut, fold };
}

/**
 * Clip rectangle for artwork on a rectangular panel: the panel bbox, grown by the bleed on
 * each side that is a free cut edge (no fold on it and no other panel just outside it).
 */
export function clipRectWithBleed(d: Dieline, panel: Panel, bleed: number): Bbox {
  const b = polyBbox(panel.polygon);
  const others = d.panels.filter((p) => p.id !== panel.id);
  const folds: Seg[] = d.folds.map((f) => ({ a: f.from, b: f.to }));
  const free = (a: Pt, c: Pt, nx: number, ny: number) => {
    const seg = { a, b: c };
    if (folds.some((f) => coverage(seg, f))) return false;
    for (const u of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      const probe = { x: a.x + (c.x - a.x) * u + nx * 0.5, y: a.y + (c.y - a.y) * u + ny * 0.5 };
      if (others.some((o) => pointInPoly(probe, o.polygon))) return false;
    }
    return true;
  };
  return {
    minX: b.minX - (free({ x: b.minX, y: b.minY }, { x: b.minX, y: b.maxY }, -1, 0) ? bleed : 0),
    maxX: b.maxX + (free({ x: b.maxX, y: b.minY }, { x: b.maxX, y: b.maxY }, 1, 0) ? bleed : 0),
    minY: b.minY - (free({ x: b.minX, y: b.minY }, { x: b.maxX, y: b.minY }, 0, -1) ? bleed : 0),
    maxY: b.maxY + (free({ x: b.minX, y: b.maxY }, { x: b.maxX, y: b.maxY }, 0, 1) ? bleed : 0),
  };
}
