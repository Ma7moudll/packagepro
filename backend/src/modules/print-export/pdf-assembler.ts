import { checkTextSafeZone, SafeZoneFinding } from './safe-zone';
import fs from 'fs';
import { deflateSync } from 'zlib';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRef, PDFString, PDFHexString, PDFBool } from 'pdf-lib';
import type { Dieline } from '../../lib/dieline-gen';
import { AppError } from '../../utils/errors';
import { PX_PER_MM, PrintExportOptions } from './config';
import { ColorConverter, Cmyk, Rgba, parseCssColor } from './colors';
import { clipRectWithBleed, dielineBbox, dielineLines } from './geometry';
import { PlacedFace, placeFace, FacePlacement } from './panel-map';
import { outlineText, PathCmd, pickFontFiles } from './text-outline';
import { PreparedImage, decodeDataUrl, prepareImage } from './images';
import { ImageReportEntry, PrintReport, reportToText } from './report';

const PT = 72 / 25.4;
export const DPI_THRESHOLD = 300;

export interface EditorLayer {
  id: string; type: string; name?: string; visible?: boolean; opacity?: number; blendMode?: string;
  position: { x: number; y: number }; rotation: number; scale: { x: number; y: number }; faceId: string;
  textProperties?: { content: string; fontFamily: string; fontSize: number; fontWeight: number; lineHeight: number; letterSpacing: number; align: 'left' | 'center' | 'right' | 'justify'; color: string; shadow?: unknown; stroke?: unknown; curveRadius?: number };
  imageProperties?: { src: string; filters?: Record<string, number> };
  shapeProperties?: { shape: string; fill: string; stroke: string; strokeWidth: number; cornerRadius?: number };
}

export interface AssembleInput {
  dieline: Dieline;
  productType: string;
  dielineType: string;
  dimensions: { length: number; width: number; height: number };
  boardThickness: { value: number; source: 'env' | 'default-assumption' };
  placements: FacePlacement[];
  /** Set when the dieline comes from an uploaded, confirmed file (see uploaded-dieline.ts). */
  dielineSource?: NonNullable<PrintReport['dielineSource']>;
  faceSizes: Record<string, { w: number; h: number }>;
  layers: EditorLayer[];
  backgroundColor: string;
  options: PrintExportOptions;
  jobId: string;
  now: Date;
}

const f = (n: number) => (Math.abs(n) < 1e-9 ? '0' : Number(n.toFixed(4)).toString());
const matrixOps = (m: number[]) => `${m.map(f).join(' ')} cm`;
const fail = (code: string, msg: string, details?: unknown) => new AppError(422, msg, code, details);

function pathOps(cmds: PathCmd[]): string {
  return cmds.map((c) => (c.op === 'Z' ? 'h' : `${c.pts.map(f).join(' ')} ${c.op === 'M' ? 'm' : c.op === 'L' ? 'l' : 'c'}`)).join('\n');
}

export async function assemblePrintPdf(inp: AssembleInput): Promise<{ pdf: Uint8Array; report: PrintReport; reportText: string }> {
  const { dieline, options } = inp;
  const warnings: string[] = [];
  const bbox = dielineBbox(dieline);
  const trimW = bbox.maxX - bbox.minX, trimH = bbox.maxY - bbox.minY;
  const markSpace = options.cropMarks ? options.cropMarkOffsetMm + options.cropMarkLengthMm : 0;
  const margin = Math.max(options.bleedMm, markSpace) + (options.slug ? 6 : 0) * 0; // slug sits inside the margin
  const pageW = trimW + 2 * margin, pageH = trimH + 2 * margin;
  const ox = margin - bbox.minX, oy = margin - bbox.minY; // blank mm -> page mm (y down)

  // ---- validate and group layers by mapped face
  const byFace = new Map<string, EditorLayer[]>();
  const mapped = new Map(inp.placements.map((p) => [p.faceId, p]));
  for (const l of inp.layers) {
    if (l.visible === false) continue;
    if (!mapped.has(l.faceId)) throw fail('PRINT_EXPORT_FACE_UNMAPPED', `Layer "${l.name || l.id}" is on face "${l.faceId}", which is not printed on this product's outside sheet (inside artwork is not supported yet).`, { layerId: l.id, faceId: l.faceId });
    if (l.blendMode && l.blendMode !== 'normal') throw fail('PRINT_EXPORT_UNSUPPORTED_LAYER', `Layer "${l.name || l.id}" uses blend mode "${l.blendMode}", which the print export does not support.`, { layerId: l.id });
    if (!Number.isFinite(l.position?.x) || !Number.isFinite(l.position?.y) || !Number.isFinite(l.rotation) || !Number.isFinite(l.scale?.x) || !Number.isFinite(l.scale?.y)) throw fail('PRINT_EXPORT_INVALID_LAYER', `Layer "${l.name || l.id}" has invalid geometry.`, { layerId: l.id });
    if (l.type === 'text') {
      const t = l.textProperties;
      if (!t) throw fail('PRINT_EXPORT_INVALID_LAYER', `Text layer "${l.id}" has no text properties.`);
      if (t.shadow || t.stroke || t.curveRadius || t.letterSpacing || t.align === 'justify') throw fail('PRINT_EXPORT_UNSUPPORTED_LAYER', `Text layer "${l.name || l.id}" uses shadow, stroke, curve, letter spacing or justify, which the print export does not support yet.`, { layerId: l.id });
    } else if (l.type === 'image') {
      const flt = l.imageProperties?.filters;
      if (flt && Object.entries(flt).some(([k, v]) => v !== (({ brightness: 100, contrast: 100, saturation: 100, blur: 0, grayscale: 0, sepia: 0, hueRotate: 0, invert: 0 } as Record<string, number>)[k]))) throw fail('PRINT_EXPORT_UNSUPPORTED_LAYER', `Image layer "${l.name || l.id}" has filters applied, which the print export does not bake in yet.`, { layerId: l.id });
    } else if (l.type === 'shape') {
      if (!['rect', 'circle'].includes(l.shapeProperties?.shape ?? '')) throw fail('PRINT_EXPORT_UNSUPPORTED_LAYER', `Shape layer "${l.name || l.id}" is a "${l.shapeProperties?.shape}", which the print export does not support yet (rect and circle only).`, { layerId: l.id });
    } else throw fail('PRINT_EXPORT_UNSUPPORTED_LAYER', `Layer "${l.name || l.id}" has unsupported type "${l.type}".`, { layerId: l.id });
    (byFace.get(l.faceId) ?? byFace.set(l.faceId, []).get(l.faceId)!).push(l);
  }

  // ---- colours
  const colors = new ColorConverter(options.iccProfilePath);
  const bg = parseCssColor(inp.backgroundColor);
  if (!bg) throw fail('PRINT_EXPORT_UNSUPPORTED_COLOR', `Canvas background colour "${inp.backgroundColor}" is not supported.`);
  const need: Rgba[] = [bg];
  const col = (layerId: string, s: string): Rgba => {
    const c = parseCssColor(s);
    if (!c) throw fail('PRINT_EXPORT_UNSUPPORTED_COLOR', `Layer ${layerId} uses colour "${s}", which the print export cannot read (use #rrggbb or rgb()).`, { layerId });
    need.push(c);
    return c;
  };
  const layerColors = new Map<string, { fill?: Rgba; stroke?: Rgba; text?: Rgba }>();
  for (const l of inp.layers) {
    if (l.visible === false) continue;
    if (l.type === 'text') layerColors.set(l.id, { text: col(l.id, l.textProperties!.color) });
    if (l.type === 'shape') layerColors.set(l.id, { fill: col(l.id, l.shapeProperties!.fill), stroke: l.shapeProperties!.strokeWidth > 0 ? col(l.id, l.shapeProperties!.stroke) : undefined });
  }
  if (options.iccProfilePath) validateIcc(options.iccProfilePath);
  await colors.prepare(need);

  // ---- images
  const images = new Map<string, PreparedImage>();
  const imageReport: ImageReportEntry[] = [];
  for (const l of inp.layers) {
    if (l.visible === false || l.type !== 'image') continue;
    const src = l.imageProperties?.src ?? '';
    const buf = decodeDataUrl(src);
    if (!buf) throw fail('PRINT_EXPORT_IMAGE_SOURCE_UNSUPPORTED', `Image layer "${l.name || l.id}" is not an embedded image (data URL). Remote or uploaded-file images are not supported by the print export yet.`, { layerId: l.id });
    const img = await prepareImage(buf, options.iccProfilePath);
    images.set(l.id, img);
    // Placed size follows the editor renderer: natural pixels are editor px, scaled by the layer scale.
    const wMm = (img.width * Math.abs(l.scale.x)) / PX_PER_MM, hMm = (img.height * Math.abs(l.scale.y)) / PX_PER_MM;
    const dpi = Math.min(img.width / (wMm / 25.4), img.height / (hMm / 25.4));
    imageReport.push({ layerId: l.id, faceId: l.faceId, pixelWidth: img.width, pixelHeight: img.height, placedWidthMm: wMm, placedHeightMm: hMm, effectiveDpi: dpi, belowThreshold: dpi < DPI_THRESHOLD });
  }

  // ---- document skeleton
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const page = doc.addPage([pageW * PT, pageH * PT]);
  const mm = (v: number) => v * PT;
  page.setMediaBox(0, 0, mm(pageW), mm(pageH));
  const boxArr = (x0: number, y0Top: number, w: number, h: number) => ctx.obj([mm(x0), mm(pageH - y0Top - h), mm(x0 + w), mm(pageH - y0Top)]);
  page.node.set(PDFName.of('TrimBox'), boxArr(margin, margin, trimW, trimH));
  page.node.set(PDFName.of('BleedBox'), boxArr(margin - options.bleedMm, margin - options.bleedMm, trimW + 2 * options.bleedMm, trimH + 2 * options.bleedMm));

  const res = ctx.obj({}) as PDFDict;
  const xobj = ctx.obj({}) as PDFDict, gs = ctx.obj({}) as PDFDict, props = ctx.obj({}) as PDFDict, cs = ctx.obj({}) as PDFDict;
  res.set(PDFName.of('XObject'), xobj); res.set(PDFName.of('ExtGState'), gs); res.set(PDFName.of('Properties'), props); res.set(PDFName.of('ColorSpace'), cs);
  page.node.set(PDFName.of('Resources'), res);

  // Optional content groups: Artwork, Dieline (with Cut and Fold under it), Marks.
  const mkOcg = (name: string) => ctx.register(ctx.obj({ Type: 'OCG', Name: PDFString.of(name) }));
  const ocgArt = mkOcg('Artwork'), ocgDie = mkOcg('Dieline'), ocgCut = mkOcg('Cut'), ocgFold = mkOcg('Fold'), ocgMarks = mkOcg('Marks');
  props.set(PDFName.of('OcArt'), ocgArt); props.set(PDFName.of('OcDie'), ocgDie); props.set(PDFName.of('OcCut'), ocgCut); props.set(PDFName.of('OcFold'), ocgFold); props.set(PDFName.of('OcMarks'), ocgMarks);
  doc.catalog.set(PDFName.of('OCProperties'), ctx.obj({
    OCGs: [ocgArt, ocgDie, ocgCut, ocgFold, ocgMarks],
    D: { Order: [ocgArt, ocgDie, [ocgCut, ocgFold], ocgMarks], ON: [ocgArt, ocgDie, ocgCut, ocgFold, ocgMarks] },
  }));

  // Spot colour "Dieline" (alternate: 100% magenta for on-screen display) and Registration ("All").
  const fn = (c1: number[]) => ctx.register(ctx.obj({ FunctionType: 2, Domain: [0, 1], C0: [0, 0, 0, 0], C1: c1, N: 1 }));
  cs.set(PDFName.of('CsDieline'), ctx.obj([PDFName.of('Separation'), PDFName.of('Dieline'), PDFName.of('DeviceCMYK'), fn([0, 1, 0, 0])]));
  cs.set(PDFName.of('CsAll'), ctx.obj([PDFName.of('Separation'), PDFName.of('All'), PDFName.of('DeviceCMYK'), fn([1, 1, 1, 1])]));
  let iccRef: PDFRef | null = null;
  if (options.iccProfilePath) {
    const prof = fs.readFileSync(options.iccProfilePath);
    const st = ctx.stream(deflateSync(prof), { Filter: 'FlateDecode', N: 4, Alternate: 'DeviceCMYK' });
    iccRef = ctx.register(st);
    cs.set(PDFName.of('CsIcc'), ctx.obj([PDFName.of('ICCBased'), iccRef]));
  }
  gs.set(PDFName.of('GsOver'), ctx.obj({ Type: 'ExtGState', OP: true, op: true, OPM: 1 }));
  const alphaNames = new Map<number, string>();
  const alphaGs = (a: number) => {
    const k = Math.round(a * 1000) / 1000;
    let n = alphaNames.get(k);
    if (!n) { n = `GsA${alphaNames.size}`; alphaNames.set(k, n); gs.set(PDFName.of(n), ctx.obj({ Type: 'ExtGState', CA: k, ca: k })); }
    return n;
  };

  const fill = (c: Cmyk) => (iccRef ? `/CsIcc cs ${c.map(f).join(' ')} scn` : `${c.map(f).join(' ')} k`);
  const stroke = (c: Cmyk) => (iccRef ? `/CsIcc CS ${c.map(f).join(' ')} SCN` : `${c.map(f).join(' ')} K`);

  // ---- artwork content
  const art: string[] = [];
  const placed: PlacedFace[] = [];
  const faceReport: PrintReport['faces'] = [];
  const fontsUsed = new Set<string>();
  const substitutions: PrintReport['text']['substitutions'] = [];
  const safeFindings: SafeZoneFinding[] = [];
  let textLayers = 0, imgIdx = 0;
  const imgNames = new Map<string, string>();

  for (const pl of inp.placements) {
    const layers = byFace.get(pl.faceId) ?? [];
    const size = inp.faceSizes[pl.faceId];
    if (!size) throw fail('PRINT_EXPORT_FACE_SIZE', `No size for face ${pl.faceId}.`);
    const pf = placeFace(dieline, pl, size.w, size.h);
    placed.push(pf);
    faceReport.push({ faceId: pl.faceId, panelId: pl.panelId, layers: layers.length });
    const clip = clipRectWithBleed(dieline, pf.panel, options.bleedMm);
    art.push('q');
    art.push(`${f(clip.minX)} ${f(clip.minY)} ${f(clip.maxX - clip.minX)} ${f(clip.maxY - clip.minY)} re W n`);
    if (bg.a > 0 && !(bg.r === 255 && bg.g === 255 && bg.b === 255)) {
      art.push(fill(colors.get(bg)));
      art.push(`${f(clip.minX)} ${f(clip.minY)} ${f(clip.maxX - clip.minX)} ${f(clip.maxY - clip.minY)} re f`);
    }
    art.push(matrixOps(pf.matrix));
    for (const l of layers) {
      art.push('q');
      if ((l.opacity ?? 1) < 1) art.push(`/${alphaGs(Math.max(0, l.opacity ?? 1))} gs`);
      const tx = l.position.x / PX_PER_MM, ty = l.position.y / PX_PER_MM;
      const cos = Math.cos(l.rotation), sin = Math.sin(l.rotation);
      art.push(matrixOps([cos, sin, -sin, cos, tx, ty])); // translate * rotate (canvas order)
      if (l.type === 'text') {
        const t = l.textProperties!;
        const c = layerColors.get(l.id)!.text!;
        const o = outlineText(t.content, { sizeMm: t.fontSize / PX_PER_MM, bold: t.fontWeight >= 600, align: t.align === 'justify' ? 'center' : t.align, lineHeight: t.lineHeight, fontDir: options.fontDir, baseDir: 'auto' });
        o.fonts.forEach((x) => fontsUsed.add(x));
        substitutions.push({ layerId: l.id, requested: t.fontFamily, used: o.fonts });
        textLayers++;
        const sz = inp.faceSizes[pl.faceId];
        const finding = checkTextSafeZone(l, { x: tx, y: ty }, { w: o.widthMm * Math.abs(l.scale.x), h: o.heightMm * Math.abs(l.scale.y) }, sz, options.safeMarginMm);
        if (finding) safeFindings.push(finding);
        art.push(matrixOps([l.scale.x, 0, 0, l.scale.y, 0, 0]));
        art.push(fill(colors.get(c)));
        art.push(pathOps(o.cmds));
        art.push('f');
      } else if (l.type === 'shape') {
        const sp = l.shapeProperties!;
        const lc = layerColors.get(l.id)!;
        art.push(matrixOps([l.scale.x / PX_PER_MM, 0, 0, l.scale.y / PX_PER_MM, 0, 0]));
        const path = sp.shape === 'circle' ? circlePath(0, 0, 50) : rectPath(-50, -50, 100, 100, sp.cornerRadius ?? 0);
        const doFill = lc.fill!.a > 0, doStroke = !!lc.stroke && lc.stroke.a > 0 && sp.strokeWidth > 0;
        if (doFill) art.push(fill(colors.get(lc.fill!)));
        if (doStroke) { art.push(stroke(colors.get(lc.stroke!))); art.push(`${f(sp.strokeWidth)} w`); }
        art.push(path);
        art.push(doFill && doStroke ? 'B' : doFill ? 'f' : doStroke ? 'S' : 'n');
      } else if (l.type === 'image') {
        const img = images.get(l.id)!;
        let name = imgNames.get(l.id);
        if (!name) {
          name = `Im${imgIdx++}`;
          imgNames.set(l.id, name);
          xobj.set(PDFName.of(name), registerImage(ctx, img, iccRef));
        }
        const w = img.width / PX_PER_MM * l.scale.x, h = img.height / PX_PER_MM * l.scale.y;
        art.push(matrixOps([w, 0, 0, -h, -w / 2, h / 2]));
        art.push(`/${name} Do`);
      }
      art.push('Q');
    }
    art.push('Q');
  }

  // ---- dieline content (spot colour, overprint)
  const { cut, fold } = dielineLines(dieline);
  const die: string[] = ['/GsOver gs', '/CsDieline CS 1 SCN', '/CsDieline cs 1 scn', '0.25 w'];
  const seg = (s: { a: { x: number; y: number }; b: { x: number; y: number } }) => `${f(s.a.x)} ${f(s.a.y)} m ${f(s.b.x)} ${f(s.b.y)} l S`;
  die.push('/OC /OcCut BDC', '[] 0 d', ...cut.map(seg), 'EMC');
  die.push('/OC /OcFold BDC', '[2 1.5] 0 d', ...fold.map(seg), 'EMC');

  // ---- marks and slug (registration colour)
  const marks: string[] = ['/CsAll CS 1 SCN', '/CsAll cs 1 scn', '0.1 w', '[] 0 d'];
  const tl = { x: bbox.minX, y: bbox.minY }, br = { x: bbox.maxX, y: bbox.maxY };
  if (options.cropMarks) {
    const off = options.cropMarkOffsetMm, len = options.cropMarkLengthMm;
    for (const [cx, cy, sx, sy] of [[tl.x, tl.y, -1, -1], [br.x, tl.y, 1, -1], [tl.x, br.y, -1, 1], [br.x, br.y, 1, 1]] as const) {
      marks.push(`${f(cx + sx * off)} ${f(cy)} m ${f(cx + sx * (off + len))} ${f(cy)} l S`);
      marks.push(`${f(cx)} ${f(cy + sy * off)} m ${f(cx)} ${f(cy + sy * (off + len))} l S`);
    }
  }
  if (options.slug && margin >= 4) {
    const slugText = `${inp.jobId} | ${inp.productType} | ${inp.now.toISOString().slice(0, 10)}`;
    const o = outlineText(slugText, { sizeMm: 2, align: 'left', fontDir: options.fontDir, baseDir: 'ltr' });
    marks.push('q', matrixOps([1, 0, 0, 1, bbox.minX + o.widthMm / 2, bbox.minY - margin + 2.5]), pathOps(o.cmds), 'f', 'Q');
  }

  // ---- assemble the single content stream (top-down mm via one flip matrix)
  const flip = `${f(PT)} 0 0 ${f(-PT)} ${f(ox * PT)} ${f((pageH - oy) * PT)} cm`;
  const content = [
    'q', flip,
    '/OC /OcArt BDC', ...art, 'EMC',
    '/OC /OcDie BDC', ...die, 'EMC',
    '/OC /OcMarks BDC', ...marks, 'EMC',
    'Q',
  ].join('\n');
  page.node.addContentStream(ctx.register(ctx.stream(content)));

  doc.setTitle(`Print file ${inp.jobId}`);
  doc.setSubject('Print-ready export: CMYK artwork on dieline, text outlined');
  doc.setProducer('PackagePro print export');
  doc.setCreator('PackagePro print export');
  doc.setCreationDate(inp.now);
  doc.setModificationDate(inp.now);
  const pdf = await doc.save({ useObjectStreams: false });

  const low = imageReport.filter((i) => i.belowThreshold);
  if (!colors.managed) warnings.push('No ICC profile is configured (ICC_PROFILE_PATH). CMYK values come from an unmanaged conversion and are not colour accurate.');
  if (imageReport.some(() => true) && !colors.managed) warnings.push('Images were converted with the same unmanaged formula.');
  warnings.push('Board thickness is a default assumption, not a factory value.');
  if (inp.dielineSource) warnings.push('Cut and fold lines are drawn from the confirmed panel-map regions, not copied from the uploaded drawing. The page covers the mapped panels only.');
  warnings.push('Artwork stops at neighbouring panels; bleed is only added on free outer cut edges.');
  for (const sf of safeFindings) {
    warnings.push(sf.kind === 'outside_face'
      ? `Text layer ${sf.layerId} on face ${sf.faceId} extends ${(-sf.clearanceMm).toFixed(1)} mm past the face edge and will be cut or folded.`
      : `Text layer ${sf.layerId} on face ${sf.faceId} is ${sf.clearanceMm.toFixed(1)} mm from the face edge, inside the ${options.safeMarginMm} mm assumed safe margin.`);
  }
  const report: PrintReport = {
    jobId: inp.jobId,
    generatedAt: inp.now.toISOString(),
    product: { type: inp.productType, dielineType: inp.dielineType, support: inp.dielineSource ? 'uploaded_dieline_confirmed' : 'supported_by_assumption' },
    ...(inp.dielineSource ? { dielineSource: inp.dielineSource } : {}),
    dimensionsMm: inp.dimensions,
    boardThickness: { valueMm: inp.boardThickness.value, source: inp.boardThickness.source, verified: false },
    page: { widthMm: pageW, heightMm: pageH, trimWidthMm: trimW, trimHeightMm: trimH, bleedMm: options.bleedMm, cropMarks: options.cropMarks },
    color: { mode: 'cmyk', managed: colors.managed, iccProfile: options.iccProfilePath ? options.iccProfilePath.split('/').pop()! : null, accuracy: 'UNKNOWN', note: colors.managed ? 'Profile applied through lcms; not checked against a press proof.' : 'Place the FOGRA39 profile at ICC_PROFILE_PATH for managed conversion.' },
    dpiThreshold: DPI_THRESHOLD,
    images: imageReport,
    lowDpiImages: low,
    text: { layers: textLayers, outlined: true, fonts: Array.from(fontsUsed), substitutions },
    faces: faceReport,
    safeZone: { marginMm: options.safeMarginMm, source: 'assumption', checked: 'text only', findings: safeFindings },
    warnings,
  };
  void pickFontFiles; void PDFArray; void PDFNumber; void PDFHexString; void PDFBool;
  return { pdf, report, reportText: reportToText(report) };
}

function rectPath(x: number, y: number, w: number, h: number, r: number): string {
  if (!(r > 0)) return `${f(x)} ${f(y)} ${f(w)} ${f(h)} re`;
  const k = 0.5522847498 * r, rr = Math.min(r, w / 2, h / 2);
  const kk = (k / r) * rr;
  const x1 = x + w, y1 = y + h;
  return [
    `${f(x + rr)} ${f(y)} m`, `${f(x1 - rr)} ${f(y)} l`, `${f(x1 - rr + kk)} ${f(y)} ${f(x1)} ${f(y + rr - kk)} ${f(x1)} ${f(y + rr)} c`,
    `${f(x1)} ${f(y1 - rr)} l`, `${f(x1)} ${f(y1 - rr + kk)} ${f(x1 - rr + kk)} ${f(y1)} ${f(x1 - rr)} ${f(y1)} c`,
    `${f(x + rr)} ${f(y1)} l`, `${f(x + rr - kk)} ${f(y1)} ${f(x)} ${f(y1 - rr + kk)} ${f(x)} ${f(y1 - rr)} c`,
    `${f(x)} ${f(y + rr)} l`, `${f(x)} ${f(y + rr - kk)} ${f(x + rr - kk)} ${f(y)} ${f(x + rr)} ${f(y)} c`, 'h',
  ].join('\n');
}
function circlePath(cx: number, cy: number, r: number): string {
  const k = 0.5522847498 * r;
  return [`${f(cx + r)} ${f(cy)} m`,
    `${f(cx + r)} ${f(cy + k)} ${f(cx + k)} ${f(cy + r)} ${f(cx)} ${f(cy + r)} c`,
    `${f(cx - k)} ${f(cy + r)} ${f(cx - r)} ${f(cy + k)} ${f(cx - r)} ${f(cy)} c`,
    `${f(cx - r)} ${f(cy - k)} ${f(cx - k)} ${f(cy - r)} ${f(cx)} ${f(cy - r)} c`,
    `${f(cx + k)} ${f(cy - r)} ${f(cx + r)} ${f(cy - k)} ${f(cx + r)} ${f(cy)} c`, 'h'].join('\n');
}

function registerImage(ctx: PDFDocument['context'], img: PreparedImage, iccRef: PDFRef | null): PDFRef {
  // Buffer holds 255 = full ink, which is the PDF DeviceCMYK convention (no Decode inversion).
  const dict: Record<string, unknown> = {
    Type: 'XObject', Subtype: 'Image', Width: img.width, Height: img.height, BitsPerComponent: 8, Filter: 'FlateDecode',
    ColorSpace: iccRef ? [PDFName.of('ICCBased'), iccRef] : 'DeviceCMYK',
  };
  if (img.alpha) {
    const sm = ctx.stream(deflateSync(img.alpha), { Type: 'XObject', Subtype: 'Image', Width: img.width, Height: img.height, BitsPerComponent: 8, ColorSpace: 'DeviceGray', Filter: 'FlateDecode' });
    dict.SMask = ctx.register(sm);
  }
  return ctx.register(ctx.stream(deflateSync(img.cmyk), dict as never));
}

function validateIcc(p: string): void {
  let b: Buffer;
  try { b = fs.readFileSync(p); } catch { throw new AppError(500, 'ICC_PROFILE_PATH is set but the file cannot be read', 'PRINT_EXPORT_ICC_UNREADABLE'); }
  if (b.length < 128 || b.toString('ascii', 36, 40) !== 'acsp' || b.toString('ascii', 16, 20) !== 'CMYK') throw new AppError(500, 'ICC_PROFILE_PATH is not a CMYK ICC profile', 'PRINT_EXPORT_ICC_INVALID');
}
export { PDFRef };
