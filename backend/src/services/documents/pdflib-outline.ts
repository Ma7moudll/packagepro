/**
 * pdf-lib with a standard font throws on Arabic ("WinAnsi cannot encode"). A line that
 * contains Arabic script is drawn as outlines (bidi-js UBA + fontkit shaping, bundled
 * Noto Sans Arabic + DejaVu), the same pipeline as the receipt and print export.
 * Cost: not selectable text.
 */
import path from 'path';
import { PDFPage, moveTo, lineTo, appendBezierCurve, closePath, fill, setFillingGrayscaleColor, pushGraphicsState, popGraphicsState } from 'pdf-lib';
import { outlineText } from '../../modules/print-export/text-outline';

const FONT_DIR = path.resolve(__dirname, '../../../assets/fonts');
const MM_TO_PT = 72 / 25.4;
export { hasArabic } from './pdfkit-arabic';

/** Draw one line with its LEFT edge at xPt and its first BASELINE at baselinePt (pdf-lib, y up). Returns the width in pt. */
export function drawOutlinedLinePdfLib(page: PDFPage, text: string, xPt: number, baselinePt: number, sizePt: number, maxWidthPt?: number): number {
  const isolated = text.replace(/\+?\d[\d.,\-/]*\d|\d/g, (m) => `\u2066${m}\u2069`);
  const t = outlineText(isolated, { sizeMm: sizePt / MM_TO_PT, align: 'left', baseDir: 'ltr', fontDir: FONT_DIR, maxWidthMm: maxWidthPt ? maxWidthPt / MM_TO_PT : undefined });
  const cx = xPt + (t.widthMm / 2) * MM_TO_PT;
  const cy = baselinePt + 0.582 * sizePt; // outline baseline sits 0.582 em below its centre
  const ops = [pushGraphicsState(), setFillingGrayscaleColor(0)];
  for (const c of t.cmds) {
    const p = c.pts;
    const X = (v: number) => cx + v * MM_TO_PT;
    const Y = (v: number) => cy - v * MM_TO_PT;
    if (c.op === 'M') ops.push(moveTo(X(p[0]), Y(p[1])));
    else if (c.op === 'L') ops.push(lineTo(X(p[0]), Y(p[1])));
    else if (c.op === 'C') ops.push(appendBezierCurve(X(p[0]), Y(p[1]), X(p[2]), Y(p[3]), X(p[4]), Y(p[5])));
    else ops.push(closePath());
  }
  ops.push(fill(), popGraphicsState());
  page.pushOperators(...ops);
  return t.widthMm * MM_TO_PT;
}
