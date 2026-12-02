/**
 * Invoice text helper. PDFKit with a standard font cannot draw Arabic (it prints
 * wrong glyphs). A line that contains Arabic script is drawn as outlines through
 * the same pipeline as the receipt and the print export (bidi-js UBA + fontkit
 * shaping, bundled Noto Sans Arabic + DejaVu). A line with no Arabic is left to
 * PDFKit, so it stays selectable text. Cost: Arabic lines are not selectable.
 */
import path from 'path';
import { outlineText } from '../../modules/print-export/text-outline';

const FONT_DIR = path.resolve(__dirname, '../../../assets/fonts');
const MM_TO_PT = 72 / 25.4;
const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

export const hasArabic = (s: string): boolean => ARABIC_RE.test(s);

export interface PdfKitLike {
  x: number; y: number; page: { width: number; margins: { left: number; right: number } };
  save(): unknown; restore(): unknown; fillColor(c: string): unknown;
  moveTo(x: number, y: number): unknown; lineTo(x: number, y: number): unknown;
  bezierCurveTo(a: number, b: number, c: number, d: number, e: number, f: number): unknown;
  closePath(): unknown; fill(): unknown;
}

/** Draws one Arabic-containing line at doc.x / doc.y (top-left, LTR base) and moves doc.y down. */
export function drawOutlinedLine(doc: PdfKitLike, text: string, sizePt: number, bold = false): void {
  const maxW = (doc.page.width - doc.page.margins.left - doc.page.margins.right) / MM_TO_PT;
  // Numbers (phones, quantities, money) stay left-to-right and in place next to Arabic words.
  const isolated = text.replace(/\+?\d[\d.,\-/]*\d|\d/g, (m) => `\u2066${m}\u2069`);
  const t = outlineText(isolated, { sizeMm: sizePt / MM_TO_PT, bold, align: 'left', maxWidthMm: maxW, baseDir: 'ltr', fontDir: FONT_DIR });
  // PDFKit puts the first baseline at y + 0.718 em (Helvetica ascender). The outline anchor puts it
  // 0.582 em below the line centre (DejaVu ascent/descent), so shift the centre to match PDFKit's text.
  const em = sizePt;
  const lines = Math.max(1, Math.round(t.heightMm / (sizePt / MM_TO_PT * 1.2)));
  const cx = doc.x + (t.widthMm / 2) * MM_TO_PT;
  const cy = doc.y + (0.718 - 0.582) * em + ((lines - 1) * 1.2 * em) / 2;
  const X = (v: number) => cx + v * MM_TO_PT;
  const Y = (v: number) => cy + v * MM_TO_PT;
  doc.save();
  doc.fillColor('#000000');
  for (const c of t.cmds) {
    const p = c.pts;
    if (c.op === 'M') doc.moveTo(X(p[0]), Y(p[1]));
    else if (c.op === 'L') doc.lineTo(X(p[0]), Y(p[1]));
    else if (c.op === 'C') doc.bezierCurveTo(X(p[0]), Y(p[1]), X(p[2]), Y(p[3]), X(p[4]), Y(p[5]));
    else doc.closePath();
  }
  doc.fill();
  doc.restore();
  doc.y += t.heightMm * MM_TO_PT;
}
