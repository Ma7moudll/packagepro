import { inflateSync } from 'zlib';

/**
 * Validation of an uploaded dieline file (SVG, PDF, AI). Pure: bytes in, report out.
 * What it can and cannot prove is stated per check. The size limits are ASSUMPTIONS, not
 * printer values. Nothing here parses artwork for production: it only decides whether the
 * file may be accepted into the admin's "dieline_pending" state.
 */
export const DIELINE_LIMITS = {
  maxBytes: 5 * 1024 * 1024, // ASSUMPTION
  minSideMm: 20, // ASSUMPTION
  maxSideMm: 2000, // ASSUMPTION: same cap as the existing print export's dimension check
} as const;

export type DielineFormat = 'svg' | 'pdf' | 'ai';
export interface DielineFileReport {
  ok: boolean;
  format: DielineFormat | null;
  widthMm: number | null;
  heightMm: number | null;
  /** Vector path content found. For PDF/AI this is a heuristic over decoded content streams. */
  vectorShapes: number;
  rasterImages: number;
  errors: Array<{ code: string; message: string }>;
  warnings: string[];
}

const MM_PER_UNIT: Record<string, number> = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6 };

export function formatFromName(fileName: string): DielineFormat | null {
  const ext = /\.([a-z0-9]+)$/i.exec(fileName.trim())?.[1]?.toLowerCase();
  return ext === 'svg' || ext === 'pdf' || ext === 'ai' ? ext : null;
}

function parseLength(raw: string | undefined): { mm: number } | { error: 'missing' | 'unit' } {
  if (raw === undefined) return { error: 'missing' };
  const m = /^\s*([0-9]*\.?[0-9]+(?:e[+-]?\d+)?)\s*([a-z%]*)\s*$/i.exec(raw);
  if (!m) return { error: 'unit' };
  const unit = m[2].toLowerCase();
  const k = MM_PER_UNIT[unit];
  if (k === undefined) return { error: 'unit' }; // px, em, %, or no unit: physical scale unknown
  return { mm: Number(m[1]) * k };
}

function checkSize(r: DielineFileReport) {
  const { minSideMm: lo, maxSideMm: hi } = DIELINE_LIMITS;
  for (const [name, v] of [['width', r.widthMm], ['height', r.heightMm]] as const) {
    if (v === null) continue;
    if (!(v >= lo && v <= hi)) r.errors.push({ code: 'size_out_of_range', message: `The ${name} is ${v.toFixed(1)} mm. It must be between ${lo} and ${hi} mm.` });
  }
}

function validateSvg(bytes: Buffer, r: DielineFileReport) {
  const text = bytes.toString('utf8');
  const rootM = /<svg\b([^>]*)>/i.exec(text);
  if (!rootM) { r.errors.push({ code: 'not_svg', message: 'The file is not an SVG document.' }); return; }
  if (/<script\b/i.test(text) || /<foreignObject\b/i.test(text) || /\son[a-z]+\s*=/i.test(text) || /<!ENTITY/i.test(text)) {
    r.errors.push({ code: 'active_content', message: 'The SVG contains scripts, event handlers, foreign objects or entities. Export a plain SVG.' });
  }
  if (/(?:xlink:)?href\s*=\s*["'](?!#|data:image\/(?:png|jpeg|jpg|gif|webp);base64)[^"']+["']/i.test(text.replace(/<image\b[^>]*>/gi, ''))) {
    r.errors.push({ code: 'external_reference', message: 'The SVG links to an external file. Export it self-contained.' });
  }
  r.rasterImages = (text.match(/<image\b/gi) ?? []).length;
  r.vectorShapes = (text.match(/<(path|line|polyline|polygon|rect|circle|ellipse)\b/gi) ?? []).length;
  if (r.rasterImages > 0) r.errors.push({ code: 'contains_raster', message: `The SVG embeds ${r.rasterImages} raster image(s). A dieline must be vector lines only.` });
  if (r.vectorShapes === 0) r.errors.push({ code: 'no_vector', message: 'The SVG has no vector paths or shapes.' });
  const attrs = rootM[1];
  const attr = (n: string) => new RegExp(`(?:^|\\s)${n}\\s*=\\s*["']([^"']*)["']`, 'i').exec(attrs)?.[1];
  const w = parseLength(attr('width')), h = parseLength(attr('height'));
  if ('mm' in w && 'mm' in h) {
    r.widthMm = w.mm; r.heightMm = h.mm;
  } else {
    r.errors.push({ code: 'scale_unknown', message: 'The SVG width and height must be written in mm, cm, in or pt (for example width="420mm"), so that 1 unit is a known physical size. px or unitless sizes are refused because the 1:1 scale cannot be proven.' });
  }
  if (r.widthMm !== null && !/viewBox/i.test(attrs)) r.warnings.push('The SVG has no viewBox. Scaling inside the file is not checked.');
  checkSize(r);
}

const MAX_INFLATED_BYTES = 16 * 1024 * 1024;

function pdfStreams(buf: Buffer): string[] {
  const s = buf.toString('latin1');
  const out: string[] = [];
  const re = /stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const start = m.index + m[0].length;
    const end = s.indexOf('endstream', start);
    if (end < 0) break;
    const raw = Buffer.from(s.slice(start, end), 'latin1');
    // Output cap: a small compressed stream must not expand into gigabytes of memory.
    try { out.push(inflateSync(raw, { maxOutputLength: MAX_INFLATED_BYTES }).toString('latin1')); } catch { out.push(raw.toString('latin1')); }
    re.lastIndex = end;
  }
  return out;
}

function validatePdf(bytes: Buffer, r: DielineFileReport) {
  const head = bytes.subarray(0, 1024).toString('latin1');
  if (!head.includes('%PDF-')) {
    if (head.startsWith('%!PS-Adobe')) r.errors.push({ code: 'ai_not_pdf_compatible', message: 'This .ai file has no PDF-compatible content. Save it again with "Create PDF Compatible File", or export an SVG or PDF.' });
    else r.errors.push({ code: 'not_pdf', message: 'The file is not a PDF (and not a PDF-compatible .ai).' });
    return;
  }
  const s = bytes.toString('latin1');
  const pages = (s.match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length;
  if (pages > 1) r.errors.push({ code: 'multiple_pages', message: `The file has ${pages} pages. Upload one page with the dieline.` });
  r.rasterImages = (s.match(/\/Subtype\s*\/Image\b/g) ?? []).length;
  if (r.rasterImages > 0) r.errors.push({ code: 'contains_raster', message: `The file embeds ${r.rasterImages} raster image(s). A dieline must be vector lines only.` });
  const streams = pdfStreams(bytes);
  r.vectorShapes = streams.filter((c) => /(?:^|\s)[mlc]\s/.test(c.replace(/\([^)]*\)/g, '')) && /(?:^|\s)(?:S|s|f\*?|B\*?|b\*?)(?:\s|$)/.test(c)).length;
  if (r.vectorShapes === 0) r.errors.push({ code: 'no_vector', message: 'No vector path drawing was found in the readable page content. (Content in compressed object streams is not inspected.)' });
  const mb = /\/MediaBox\s*\[\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*\]/.exec(s);
  const uu = /\/UserUnit\s+([\d.]+)/.exec(s);
  if (!mb) {
    r.errors.push({ code: 'size_unreadable', message: 'The page size (MediaBox) could not be read.' });
  } else {
    const k = (uu ? Number(uu[1]) : 1) * 25.4 / 72;
    r.widthMm = Math.abs(Number(mb[3]) - Number(mb[1])) * k;
    r.heightMm = Math.abs(Number(mb[4]) - Number(mb[2])) * k;
    r.warnings.push('PDF/AI page size is the page box, not the drawn dieline. A page larger than the artwork passes this check.');
  }
  checkSize(r);
}

export function validateDielineFile(fileName: unknown, bytes: Buffer | null): DielineFileReport {
  const r: DielineFileReport = { ok: false, format: null, widthMm: null, heightMm: null, vectorShapes: 0, rasterImages: 0, errors: [], warnings: [] };
  if (typeof fileName !== 'string' || !fileName.trim() || fileName.length > 200) { r.errors.push({ code: 'bad_name', message: 'A file name is required.' }); return r; }
  r.format = formatFromName(fileName);
  if (!r.format) { r.errors.push({ code: 'bad_format', message: 'Only .svg, .pdf and .ai files are accepted.' }); return r; }
  if (!bytes || bytes.length === 0) { r.errors.push({ code: 'empty', message: 'The file is empty.' }); return r; }
  if (bytes.length > DIELINE_LIMITS.maxBytes) { r.errors.push({ code: 'too_large', message: `The file is larger than ${DIELINE_LIMITS.maxBytes / 1024 / 1024} MB.` }); return r; }
  if (r.format === 'svg') validateSvg(bytes, r); else validatePdf(bytes, r);
  r.ok = r.errors.length === 0;
  return r;
}
