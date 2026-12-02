import { describe, expect, it } from 'vitest';
import { deflateSync } from 'zlib';
import { validateDielineFile } from './dieline-file';
import { FACE_IDS, uploadedDielineGate, validatePanelMap, type PanelMapEntry } from './dieline-map';
import { renderBasicPreview } from './dieline-preview';

const svg = (attrs: string, body: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${body}</svg>`);
const GOOD = svg('width="420mm" height="300mm" viewBox="0 0 420 300"', '<path d="M0 0 L420 0 L420 300 Z" fill="none" stroke="#000"/>');

function pdf(opts: { media?: string; content?: string; image?: boolean; pages?: number; compress?: boolean }) {
  const content = opts.content ?? '0 0 m 100 0 l 100 100 l S';
  const stream = opts.compress ? deflateSync(Buffer.from(content)).toString('latin1') : content;
  const pages = Array.from({ length: opts.pages ?? 1 }, () => `<< /Type /Page /MediaBox [${opts.media ?? '0 0 1190.55 850.39'}] >>`).join('\n');
  return Buffer.from(`%PDF-1.4\n${pages}\n${opts.image ? '<< /Type /XObject /Subtype /Image >>\n' : ''}<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\n%%EOF`, 'latin1');
}

describe('validateDielineFile', () => {
  it('accepts a vector SVG with mm size and reports the size', () => {
    const r = validateDielineFile('mailer.svg', GOOD);
    expect(r.ok).toBe(true);
    expect([r.widthMm, r.heightMm]).toEqual([420, 300]);
  });
  it('converts cm / in / pt', () => {
    const r = validateDielineFile('a.svg', svg('width="42cm" height="11.811in"', '<rect width="1" height="1"/>'));
    expect(r.widthMm).toBeCloseTo(420); expect(r.heightMm).toBeCloseTo(300, 0);
  });
  it('refuses px and unitless sizes: the 1:1 scale cannot be proven', () => {
    for (const a of ['width="420px" height="300px"', 'width="420" height="300"', 'viewBox="0 0 420 300"']) {
      const r = validateDielineFile('a.svg', svg(a, '<path d="M0 0L1 1"/>'));
      expect(r.ok, a).toBe(false);
      expect(r.errors.map((e) => e.code)).toContain('scale_unknown');
    }
  });
  it('refuses an SVG that embeds a raster image, even next to vector lines', () => {
    const r = validateDielineFile('a.svg', svg('width="420mm" height="300mm"', '<path d="M0 0L1 1"/><image href="data:image/png;base64,AAAA" width="10" height="10"/>'));
    expect(r.ok).toBe(false); expect(r.errors.map((e) => e.code)).toContain('contains_raster'); expect(r.rasterImages).toBe(1);
  });
  it('refuses an SVG with no shapes', () => {
    expect(validateDielineFile('a.svg', svg('width="420mm" height="300mm"', '<text>hi</text>')).errors.map((e) => e.code)).toContain('no_vector');
  });
  it('refuses scripts, event handlers and external links', () => {
    for (const body of ['<script>alert(1)</script><path d="M0 0L1 1"/>', '<path onclick="x()" d="M0 0L1 1"/>', '<use href="https://evil.example/x.svg#a"/><path d="M0 0L1 1"/>']) {
      expect(validateDielineFile('a.svg', svg('width="420mm" height="300mm"', body)).ok, body).toBe(false);
    }
  });
  it('refuses sizes outside 20..2000 mm', () => {
    expect(validateDielineFile('a.svg', svg('width="5mm" height="300mm"', '<path d="M0 0L1 1"/>')).errors.map((e) => e.code)).toContain('size_out_of_range');
    expect(validateDielineFile('a.svg', svg('width="420mm" height="3000mm"', '<path d="M0 0L1 1"/>')).ok).toBe(false);
  });
  it('refuses bad names, formats, empty and oversize files', () => {
    expect(validateDielineFile('a.png', GOOD).errors[0].code).toBe('bad_format');
    expect(validateDielineFile('', GOOD).errors[0].code).toBe('bad_name');
    expect(validateDielineFile('a.svg', Buffer.alloc(0)).errors[0].code).toBe('empty');
    expect(validateDielineFile('a.svg', Buffer.alloc(5 * 1024 * 1024 + 1, 'a')).errors[0].code).toBe('too_large');
    expect(validateDielineFile('a.svg', Buffer.from('hello')).errors[0].code).toBe('not_svg');
  });
  it('accepts a vector PDF (plain and compressed content) and reads the MediaBox in mm', () => {
    for (const compress of [false, true]) {
      const r = validateDielineFile('d.pdf', pdf({ compress }));
      expect(r.ok, String(compress)).toBe(true);
      expect(r.widthMm).toBeCloseTo(420, 0); expect(r.heightMm).toBeCloseTo(300, 0);
    }
  });
  it('refuses PDF with an embedded image, several pages, no paths, or an unreadable size', () => {
    expect(validateDielineFile('d.pdf', pdf({ image: true })).errors.map((e) => e.code)).toContain('contains_raster');
    expect(validateDielineFile('d.pdf', pdf({ pages: 2 })).errors.map((e) => e.code)).toContain('multiple_pages');
    expect(validateDielineFile('d.pdf', pdf({ content: 'BT /F1 12 Tf (hello) Tj ET' })).errors.map((e) => e.code)).toContain('no_vector');
    expect(validateDielineFile('d.pdf', Buffer.from('%PDF-1.4\nstream\n0 0 m 1 1 l S\nendstream')).errors.map((e) => e.code)).toContain('size_unreadable');
  });
  it('treats .ai as PDF-compatible only; legacy PostScript .ai is refused with a reason', () => {
    expect(validateDielineFile('d.ai', pdf({})).ok).toBe(true);
    expect(validateDielineFile('d.ai', Buffer.from('%!PS-Adobe-3.0\n...')).errors[0].code).toBe('ai_not_pdf_compatible');
    expect(validateDielineFile('d.pdf', Buffer.from('not a pdf')).errors[0].code).toBe('not_pdf');
  });
});

const entry = (faceId: any, x: number, y = 0, extra: Partial<PanelMapEntry> = {}): PanelMapEntry => ({ faceId, kind: 'wall', rotation: 0, mirror: 'none', x, y, w: 50, h: 50, ...extra });
const FULL = FACE_IDS.map((f, i) => entry(f, i * 60));
const BLANK = { widthMm: 420, heightMm: 300 };

describe('validatePanelMap', () => {
  it('accepts a complete, non-overlapping map', () => {
    const r = validatePanelMap(FULL, BLANK);
    expect(r).toMatchObject({ ok: true, complete: true, missingFaces: [] });
  });
  it('accepts a partial draft and lists the missing faces', () => {
    const r = validatePanelMap([entry('top', 0)], BLANK);
    expect(r).toMatchObject({ ok: true, complete: false });
    if (r.ok) expect(r.missingFaces).toEqual(['bottom', 'front', 'back', 'left', 'right']);
  });
  it('rejects rotation 45, unknown mirror, unknown face, bad kind, non-numbers', () => {
    for (const bad of [entry('top', 0, 0, { rotation: 45 as any }), entry('top', 0, 0, { mirror: 'diag' as any }), entry('lid' as any, 0), entry('top', 0, 0, { kind: 'x' as any }), entry('top', 'a' as any)]) {
      expect(validatePanelMap([bad], BLANK).ok).toBe(false);
    }
  });
  it('rejects duplicate faces, overlapping regions, regions outside the blank, tiny regions', () => {
    expect(validatePanelMap([entry('top', 0), entry('top', 100)], BLANK).ok).toBe(false);
    expect(validatePanelMap([entry('top', 0), entry('front', 25)], BLANK).ok).toBe(false);
    expect(validatePanelMap([entry('top', 400)], BLANK).ok).toBe(false);
    expect(validatePanelMap([entry('top', 0, 0, { w: 2 })], BLANK).ok).toBe(false);
    expect(validatePanelMap('x', BLANK).ok).toBe(false);
  });
  it('allows panels that only touch (shared fold edge)', () => {
    expect(validatePanelMap([entry('top', 0), entry('front', 50)], BLANK).ok).toBe(true);
  });
});

describe('uploadedDielineGate: export stays locked until the map is confirmed', () => {
  it('locks with no dieline, pending, failed file, or unconfirmed map; unlocks only when all hold', () => {
    expect(uploadedDielineGate(null)).toEqual({ export: 'locked', reason: 'no_dieline' });
    expect(uploadedDielineGate({ status: 'DIELINE_PENDING', fileOk: true, mapConfirmed: true }).export).toBe('locked');
    expect(uploadedDielineGate({ status: 'READY', fileOk: false, mapConfirmed: true }).export).toBe('locked');
    expect(uploadedDielineGate({ status: 'READY', fileOk: true, mapConfirmed: false })).toEqual({ export: 'locked', reason: 'map_not_confirmed' });
    expect(uploadedDielineGate({ status: 'READY', fileOk: true, mapConfirmed: true }).export).toBe('unlocked_for_uploaded_dieline');
  });
});

describe('renderBasicPreview (fallback renderer behind the preview seam)', () => {
  it('draws one coloured region per mapped face with its rotation and mirror', () => {
    const { svg: out } = renderBasicPreview({ blankWidthMm: 420, blankHeightMm: 300, underlayDataUri: null, panels: [entry('top', 0, 0, { rotation: 90, mirror: 'horizontal' }), entry('front', 60)] });
    expect(out.match(/<rect x=/g)).toHaveLength(2);
    expect(out).toContain('rotate(90)'); expect(out).toContain('scale(-1 1)');
    expect(out).not.toContain('<image');
  });
  it('adds the uploaded SVG as an underlay when given', () => {
    expect(renderBasicPreview({ blankWidthMm: 10, blankHeightMm: 10, underlayDataUri: 'data:image/svg+xml;base64,AAAA', panels: [] }).svg).toContain('<image href="data:image/svg+xml;base64,AAAA"');
  });
});
