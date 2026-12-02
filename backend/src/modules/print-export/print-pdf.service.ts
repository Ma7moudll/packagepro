import { randomUUID } from 'crypto';
import { AppError } from '../../utils/errors';
import { generateDieline } from '../../lib/dieline-gen';
import { boardThicknessMm, exportSupport, loadOptions, PrintExportOptions } from './config';
import { assemblePrintPdf, EditorLayer } from './pdf-assembler';
import { PLACEMENTS } from './panel-map';
import { isDielineProduct } from '../../services/dielines/dieline-map';
import type { PrintReport } from './report';
import { dielineFromMap, mapFaceProblems, placementsFromMap, resolveUploadedDieline, type UploadedDielineExport } from './uploaded-dieline';

export interface PrintPdfResult { pdf: Uint8Array; report: PrintReport; reportText: string; filename: string }

function faceSize(faceId: string, d: { length: number; width: number; height: number }): { w: number; h: number } {
  const id = faceId.replace('inside_', '');
  if (id === 'top' || id === 'bottom') return { w: d.length, h: d.width };
  if (id === 'left' || id === 'right') return { w: d.width, h: d.height };
  return { w: d.length, h: d.height };
}

export async function generatePrintPdf(designData: any, opts: { options?: Partial<PrintExportOptions>; jobId?: string; now?: Date; uploadedDieline?: UploadedDielineExport | null } = {}): Promise<PrintPdfResult> {
  const model = designData?.model;
  const productType: string | undefined = model?.type;
  if (!productType || typeof productType !== 'string') throw new AppError(422, 'The saved design has no product type', 'PRINT_EXPORT_INVALID_DESIGN');
  // An uploaded dieline drives the export only when it is READY, valid, intact and its map is confirmed.
  // Otherwise (none, pending, unconfirmed, tampered) nothing changes: the built-in path below runs as before.
  const uploaded = opts.uploadedDieline && opts.uploadedDieline.productType === productType ? opts.uploadedDieline : null;
  const resolved = uploaded ? resolveUploadedDieline(uploaded) : null;
  const useUploaded = !!resolved && resolved.use && isDielineProduct(productType);
  let dielineType = '';
  let placements: ReturnType<typeof placementsFromMap> | undefined;
  if (!useUploaded) {
    const support = exportSupport(productType);
    if (support.status === 'export_blocked') throw new AppError(422, support.message, 'EXPORT_BLOCKED_DIELINE_PENDING', { reason: support.reason, productType, ...(resolved && !resolved.use ? { uploadedDieline: resolved.reason } : {}) });
    placements = PLACEMENTS[productType];
    if (!support.panelMap || !placements) {
      throw new AppError(422, `Print export for "${productType}" is not wired yet: its dieline is generated but the editor-face to panel map is not written (panel_map_pending).`, 'EXPORT_BLOCKED_PANEL_MAP_PENDING', { reason: 'panel_map_pending', productType, ...(resolved && !resolved.use ? { uploadedDieline: resolved.reason } : {}) });
    }
    dielineType = support.dielineType;
  }
  const dims = model.dimensions;
  const okDim = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 2000;
  if (!dims || !okDim(dims.length) || !okDim(dims.width) || !okDim(dims.height)) throw new AppError(422, 'The saved design has invalid dimensions', 'PRINT_EXPORT_INVALID_DESIGN');
  if ((model.printCoverage ?? 'outside') !== 'outside') throw new AppError(422, 'Only outside printing is supported by the print export yet (inside or both-sides artwork needs a second sheet side).', 'PRINT_EXPORT_COVERAGE_UNSUPPORTED');
  const layers: EditorLayer[] = Array.isArray(designData.layers) ? designData.layers : [];
  const thickness = boardThicknessMm(productType);
  const options = loadOptions(opts.options);
  if (!(options.bleedMm >= 0 && options.bleedMm <= 10)) throw new AppError(400, 'bleedMm must be between 0 and 10', 'PRINT_EXPORT_BAD_OPTIONS');
  let dieline;
  let dielineSource;
  if (useUploaded && resolved && resolved.use) {
    placements = placementsFromMap(uploaded!.panels);
    const problems = mapFaceProblems(uploaded!.panels, (id) => faceSize(id, dims));
    if (problems.length) throw new AppError(422, `The confirmed panel map does not fit this design's size: ${problems.join('; ')}`, 'EXPORT_BLOCKED_MAP_SIZE_MISMATCH', { reason: 'map_size_mismatch', productType, problems });
    dieline = dielineFromMap(uploaded!.widthMm, uploaded!.heightMm, uploaded!.panels);
    dielineType = 'uploaded';
    dielineSource = { ...resolved.source, drawnLines: 'panel-map regions, not the uploaded drawing' as const };
  } else {
    dieline = generateDieline(dielineType as any, { length: dims.length, width: dims.width, height: dims.height, thickness: thickness.value });
  }
  const faceSizes: Record<string, { w: number; h: number }> = {};
  for (const p of placements!) faceSizes[p.faceId] = faceSize(p.faceId, dims);
  const jobId = opts.jobId ?? `PP-${randomUUID().slice(0, 8)}`;
  const out = await assemblePrintPdf({
    dieline, productType, dielineType,
    dimensions: { length: dims.length, width: dims.width, height: dims.height },
    boardThickness: thickness, placements: placements!, faceSizes, layers,
    backgroundColor: designData?.canvas?.backgroundColor ?? '#ffffff',
    options, jobId, now: opts.now ?? new Date(), ...(dielineSource ? { dielineSource } : {}),
  });
  return { ...out, filename: `${productType}-${jobId}-print.pdf` };
}
