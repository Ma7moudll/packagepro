/**
 * T113: order receipt / pro-forma PDF rendered on the backend with the same
 * text pipeline as the print export (bidi-js UBA + fontkit shaping, bundled
 * Noto Sans Arabic and DejaVu). Chosen over a frontend jsPDF render because
 * jsPDF with a system font cannot shape Arabic. Cost: text is drawn as
 * outlines, so it is NOT selectable or searchable in the PDF. Content and
 * labels come from the email templates (one source).
 *
 * Page: A4 portrait. Colour: RGB (a receipt, not print artwork).
 */
import path from 'path';
import { PDFDocument, moveTo, lineTo, appendBezierCurve, closePath, fill, setFillingGrayscaleColor, pushGraphicsState, popGraphicsState } from 'pdf-lib';
import { outlineText, PathCmd } from '../../modules/print-export/text-outline';
import {
  buildCustomerDocument,
  OrderEmailData,
  OrderEmailOptions,
} from '../email/order-email-templates';

/** Left-to-right isolate: keeps phone numbers, emails, money and dates intact inside RTL text. Not drawn. */
const LTR = (v: string) => `\u2066${v}\u2069`;

const FONT_DIR = path.resolve(__dirname, '../../../assets/fonts');
const MM = 72 / 25.4;
const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 18;

/** Even-odd is not needed: glyph contours wind correctly, so a nonzero fill like the print export uses. */
function drawOutline(page: ReturnType<PDFDocument['addPage']>, cmds: PathCmd[]) {
  const X = (v: number) => v * MM;
  const Y = (v: number) => (PAGE_H - v) * MM;
  const ops = [pushGraphicsState(), setFillingGrayscaleColor(0)];
  for (const c of cmds) {
    const p = c.pts;
    if (c.op === 'M') ops.push(moveTo(X(p[0]), Y(p[1])));
    else if (c.op === 'L') ops.push(lineTo(X(p[0]), Y(p[1])));
    else if (c.op === 'C') ops.push(appendBezierCurve(X(p[0]), Y(p[1]), X(p[2]), Y(p[3]), X(p[4]), Y(p[5])));
    else ops.push(closePath());
  }
  ops.push(fill(), popGraphicsState());
  page.pushOperators(...ops);
}

export async function renderReceiptPdf(order: OrderEmailData, opts: OrderEmailOptions): Promise<Uint8Array> {
  const doc = buildCustomerDocument(order, opts);
  const rtl = opts.language === 'ar';
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${doc.heading} ${order.orderNumber}`);
  const pages = [pdf.addPage([PAGE_W * MM, PAGE_H * MM])];
  let y = MARGIN;

  const place = (cmds: PathCmd[], dx: number, dy: number): PathCmd[] =>
    cmds.map((c) => ({ op: c.op, pts: c.pts.map((v, i) => (i % 2 === 0 ? v + dx : v + dy)) }));

  /** Draw text with its top-left (LTR) or top-right (RTL) at the column edge. Returns height used. */
  function text(s: string, xEdge: number, size: number, o: { bold?: boolean; maxW?: number; toRight?: boolean } = {}): number {
    if (!s) return 0;
    const t = outlineText(s, {
      sizeMm: size, bold: o.bold, align: o.toRight ? 'right' : 'left', maxWidthMm: o.maxW,
      baseDir: rtl ? 'rtl' : 'ltr', fontDir: FONT_DIR,
    });
    const cx = o.toRight ? xEdge - t.widthMm / 2 : xEdge + t.widthMm / 2;
    drawOutline(pages[pages.length - 1], place(t.cmds, cx, y + t.heightMm / 2));
    return t.heightMm;
  }
  const ensure = (h: number) => {
    if (y + h > PAGE_H - MARGIN) { pages.push(pdf.addPage([PAGE_W * MM, PAGE_H * MM])); y = MARGIN; }
  };
  const left = MARGIN, right = PAGE_W - MARGIN;
  const edge = rtl ? right : left; // where a reading line starts
  const rule = () => {
    pages[pages.length - 1].drawLine({ start: { x: left * MM, y: (PAGE_H - y) * MM }, end: { x: right * MM, y: (PAGE_H - y) * MM }, thickness: 0.4 });
    y += 2;
  };

  y += text(doc.heading, edge, 7, { bold: true, toRight: rtl, maxW: right - left }) + 3;
  y += text(doc.intro, edge, 3.6, { toRight: rtl, maxW: right - left }) + 4;
  for (const [k, v] of doc.lines) {
    ensure(6);
    const hk = text(k, edge, 3.6, { bold: true, toRight: rtl, maxW: 55 });
    const vx = rtl ? right - 60 : left + 60;
    const hv = text(rtl && /^[\x20-\x7E+]+$/.test(v) ? LTR(v) : v, vx, 3.6, { toRight: rtl, maxW: right - left - 60 });
    y += Math.max(hk, hv) + 1.6;
  }
  y += 2; rule();

  // Items table. Column edges from the reading start; RTL mirrors the order.
  const W = right - left;
  const cols = [0.46, 0.12, 0.21, 0.21].map((f) => f * W);
  const startX = (i: number) => {
    const off = cols.slice(0, i).reduce((a, b) => a + b, 0);
    return rtl ? right - off : left + off;
  };
  const header = [doc.labels.items, doc.labels.quantity, doc.labels.unitPrice, doc.labels.amount];
  header.forEach((h, i) => text(h, startX(i), 3.4, { bold: true, toRight: rtl, maxW: cols[i] - 2 }));
  y += 6; rule();
  for (const it of doc.itemRows) {
    ensure(12);
    const num = (v: string) => (rtl ? LTR(v) : v);
    const cells = [it.name, num(String(it.quantity)), num(doc.money(it.unitPrice)), num(doc.money(it.totalPrice))];
    const hs = cells.map((c, i) => text(c, startX(i), 3.4, { toRight: rtl, maxW: cols[i] - 2 }));
    y += Math.max(...hs) + 2.4;
  }
  rule(); y += 2;
  for (const [k, v] of doc.totals) {
    ensure(7);
    const last = k === doc.totals[doc.totals.length - 1][0];
    const hk = text(k, edge, last ? 4.2 : 3.6, { bold: last, toRight: rtl, maxW: 80 });
    const hv = text(rtl ? LTR(v) : v, rtl ? right - 90 : left + 90, last ? 4.2 : 3.6, { bold: last, toRight: rtl, maxW: right - left - 90 });
    y += Math.max(hk, hv) + 1.8;
  }
  if (doc.transfer) {
    y += 4; ensure(30);
    y += text(doc.labels.transferInstructions, edge, 4, { bold: true, toRight: rtl }) + 2;
    if (doc.transfer.reference) {
      y += text(`${doc.labels.transferReference}: ${doc.transfer.reference}`, edge, 3.6, { toRight: rtl, maxW: W }) + 2;
    }
    if (doc.transfer.instructions) y += text(doc.transfer.instructions, edge, 3.6, { toRight: rtl, maxW: W }) + 2;
  }
  if (doc.address) {
    y += 3; ensure(10);
    y += text(doc.address, edge, 3.4, { toRight: rtl, maxW: W }) + 2;
  }
  y += 6; ensure(18);
  const f = doc.footerContact;
  for (const line of [f.address, `${f.email}  ${f.phone}`]) y += text(line, edge, 3.2, { toRight: rtl, maxW: W }) + 1.4;
  return pdf.save();
}
