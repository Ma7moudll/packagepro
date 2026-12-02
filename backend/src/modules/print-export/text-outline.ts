import fs from 'fs';
import path from 'path';
import * as fontkit from 'fontkit';
import bidiFactory from 'bidi-js';

const bidi = bidiFactory();

export type PathCmd = { op: 'M' | 'L' | 'C' | 'Z'; pts: number[] };

export interface OutlinedText {
  /** Path in mm, origin at the text anchor (centre of the widest line, vertical centre of the block), y DOWN. */
  cmds: PathCmd[];
  widthMm: number;
  heightMm: number;
  fonts: string[];
}

interface Loaded { font: fontkit.Font; file: string }
const cache = new Map<string, Loaded>();

function load(dir: string, file: string): Loaded {
  const full = path.join(dir, file);
  let l = cache.get(full);
  if (!l) {
    if (!fs.existsSync(full)) throw new Error(`font file missing: ${full}`);
    l = { font: fontkit.openSync(full), file };
    cache.set(full, l);
  }
  return l;
}

const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const BIDI_FORMAT_RE = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/;
const isArabic = (ch: string) => ARABIC_RE.test(ch);

/** The editor stores CSS family names. We map them to bundled files and report every substitution. */
export function pickFontFiles(bold: boolean): { latin: string; arabic: string } {
  return bold ? { latin: 'DejaVuSans-Bold.ttf', arabic: 'NotoSansArabic-Bold.ttf' } : { latin: 'DejaVuSans.ttf', arabic: 'NotoSansArabic-Regular.ttf' };
}

interface Piece { text: string; rtl: boolean; arabic: boolean }

/** Full Unicode Bidi Algorithm (bidi-js) -> visual-order runs, split further by script for font choice. */
export function visualPieces(line: string, baseDir: 'ltr' | 'rtl' | 'auto' = 'auto'): Piece[] {
  if (line.length === 0) return [];
  const dir = baseDir === 'auto' ? undefined : baseDir;
  const emb = bidi.getEmbeddingLevels(line, dir);
  const idx = bidi.getReorderedIndices(line, emb);
  const mirrored = bidi.getMirroredCharactersMap(line, emb.levels);
  const chars = idx.map((i) => ({ ch: mirrored.get(i) ?? line[i], level: emb.levels[i], src: i }));
  const pieces: Piece[] = [];
  // Bidi formatting characters steer the algorithm and must never be drawn.
  for (const c of chars.filter((x) => !BIDI_FORMAT_RE.test(x.ch))) {
    const rtl = c.level % 2 === 1;
    const arabic = isArabic(c.ch);
    const last = pieces[pieces.length - 1];
    if (last && last.rtl === rtl && last.arabic === arabic) last.text += c.ch;
    else pieces.push({ text: c.ch, rtl, arabic });
  }
  // A visual RTL run was reversed by the reordering above, so its characters are in visual order.
  // Shaping needs logical order, so reverse the RTL pieces back before shaping.
  for (const p of pieces) if (p.rtl) p.text = Array.from(p.text).reverse().join('');
  return pieces;
}

interface ShapedLine { cmds: PathCmd[]; width: number }

function shapeLine(line: string, sizeMm: number, bold: boolean, dir: 'ltr' | 'rtl' | 'auto', fontDir: string, used: Set<string>): ShapedLine {
  const files = pickFontFiles(bold);
  const cmds: PathCmd[] = [];
  let x = 0;
  for (const p of visualPieces(line, dir)) {
    const { font, file } = load(fontDir, p.arabic ? files.arabic : files.latin);
    used.add(file);
    const scale = sizeMm / font.unitsPerEm;
    const run = font.layout(p.text, undefined, p.arabic ? 'arab' : undefined, undefined, p.rtl ? 'rtl' : 'ltr');
    // fontkit returns glyphs in visual (left to right) order for RTL runs.
    let penX = 0;
    run.glyphs.forEach((g, i) => {
      const pos = run.positions[i];
      for (const c of g.path.commands) {
        const a = c.args;
        const tx = (px: number) => x + (penX + pos.xOffset + px) * scale;
        const ty = (py: number) => -(pos.yOffset + py) * scale;
        if (c.command === 'moveTo') cmds.push({ op: 'M', pts: [tx(a[0]), ty(a[1])] });
        else if (c.command === 'lineTo') cmds.push({ op: 'L', pts: [tx(a[0]), ty(a[1])] });
        else if (c.command === 'bezierCurveTo') cmds.push({ op: 'C', pts: [tx(a[0]), ty(a[1]), tx(a[2]), ty(a[3]), tx(a[4]), ty(a[5])] });
        else if (c.command === 'quadraticCurveTo') {
          // Elevate to cubic from the current point.
          const prev = lastPoint(cmds);
          const cx = tx(a[0]), cy = ty(a[1]), ex = tx(a[2]), ey = ty(a[3]);
          cmds.push({ op: 'C', pts: [prev[0] + (2 / 3) * (cx - prev[0]), prev[1] + (2 / 3) * (cy - prev[1]), ex + (2 / 3) * (cx - ex), ey + (2 / 3) * (cy - ey), ex, ey] });
        } else if (c.command === 'closePath') cmds.push({ op: 'Z', pts: [] });
      }
      penX += pos.xAdvance;
    });
    x += penX * scale;
  }
  return { cmds, width: x };
}

function lastPoint(cmds: PathCmd[]): [number, number] {
  for (let i = cmds.length - 1; i >= 0; i--) {
    const p = cmds[i].pts;
    if (p.length >= 2) return [p[p.length - 2], p[p.length - 1]];
  }
  return [0, 0];
}

export interface OutlineOptions {
  sizeMm: number;
  bold?: boolean;
  align?: 'left' | 'center' | 'right';
  lineHeight?: number;
  /** If set, long lines are wrapped at word boundaries to this width. */
  maxWidthMm?: number;
  baseDir?: 'ltr' | 'rtl' | 'auto';
  fontDir: string;
}

/** Splits on \n and (optionally) wraps words to maxWidthMm using the shaped widths. */
function layoutLines(text: string, o: OutlineOptions, used: Set<string>): string[] {
  const hard = text.split(/\r?\n/);
  if (!o.maxWidthMm) return hard;
  const out: string[] = [];
  for (const h of hard) {
    const words = h.split(/\s+/).filter(Boolean);
    let cur = '';
    for (const w of words) {
      const trial = cur ? `${cur} ${w}` : w;
      if (cur && shapeLine(trial, o.sizeMm, !!o.bold, o.baseDir ?? 'auto', o.fontDir, used).width > o.maxWidthMm) { out.push(cur); cur = w; }
      else cur = trial;
    }
    out.push(cur);
  }
  return out;
}

export function outlineText(text: string, o: OutlineOptions): OutlinedText {
  const used = new Set<string>();
  const lines = layoutLines(text, o, used);
  const lh = o.sizeMm * (o.lineHeight ?? 1.2);
  const shaped = lines.map((l) => shapeLine(l, o.sizeMm, !!o.bold, o.baseDir ?? 'auto', o.fontDir, used));
  const widest = Math.max(0, ...shaped.map((s) => s.width));
  const align = o.align ?? 'center';
  const ref = load(o.fontDir, pickFontFiles(!!o.bold).latin).font;
  const k = o.sizeMm / ref.unitsPerEm;
  // Canvas "middle" baseline: the em square's middle sits on the anchor.
  const baselineFromMiddle = ((ref.ascent - ref.descent) / 2) * k;
  const blockH = lh * (shaped.length - 1);
  const cmds: PathCmd[] = [];
  shaped.forEach((s, li) => {
    const dx = align === 'center' ? -s.width / 2 : align === 'right' ? widest / 2 - s.width : -widest / 2;
    const dy = baselineFromMiddle - blockH / 2 + li * lh;
    for (const c of s.cmds) {
      const pts = c.pts.map((v, i) => (i % 2 === 0 ? v + dx : v + dy));
      cmds.push({ op: c.op, pts });
    }
  });
  return { cmds, widthMm: widest, heightMm: lh * shaped.length, fonts: Array.from(used) };
}
