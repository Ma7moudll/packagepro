import { createHash } from 'crypto';
import { prisma } from '../../lib/prisma';
import { NotFoundError, ValidationError } from '../../utils/errors';
import { AuditAction } from '../../types';
import { validateDielineFile, type DielineFileReport } from '../../services/dielines/dieline-file';
import { DIELINE_PRODUCTS, isDielineProduct, uploadedDielineGate, validatePanelMap, type PanelMapEntry } from '../../services/dielines/dieline-map';
import { renderBasicPreview, type DielinePreviewRenderer } from '../../services/dielines/dieline-preview';

/** The preview renderer is swappable: pass another renderer to getPreview (the colour-test module). */
export interface DielineAdminView {
  productType: string;
  hasDieline: boolean;
  status: 'DIELINE_PENDING' | 'READY';
  fileName: string | null;
  format: string | null;
  byteSize: number | null;
  widthMm: number | null;
  heightMm: number | null;
  validation: DielineFileReport | null;
  panels: PanelMapEntry[];
  mapComplete: boolean;
  mapConfirmed: boolean;
  /** Always present: the state of export for an UPLOADED dieline. Not wired to the print export yet. */
  exportGate: ReturnType<typeof uploadedDielineGate>;
}

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

function view(productType: string, a: any | null): DielineAdminView {
  if (!a) {
    return { productType, hasDieline: false, status: 'DIELINE_PENDING', fileName: null, format: null, byteSize: null, widthMm: null, heightMm: null, validation: null, panels: [], mapComplete: false, mapConfirmed: false, exportGate: uploadedDielineGate(null) };
  }
  const panels: PanelMapEntry[] = Array.isArray(a.panelMap) ? a.panelMap : [];
  const validation = a.validation as DielineFileReport;
  return {
    productType, hasDieline: true, status: a.status, fileName: a.fileName, format: a.format, byteSize: a.byteSize,
    widthMm: n(a.widthMm), heightMm: n(a.heightMm), validation, panels,
    mapComplete: panels.length === 6, mapConfirmed: !!a.mapConfirmedAt,
    exportGate: uploadedDielineGate({ status: a.status, fileOk: !!validation?.ok, mapConfirmed: !!a.mapConfirmedAt }),
  };
}

function product(p: unknown): string {
  if (!isDielineProduct(p)) throw new ValidationError(`Unknown product. Supported: ${DIELINE_PRODUCTS.join(', ')}`);
  return p;
}

export async function listDielines(): Promise<DielineAdminView[]> {
  const rows = await prisma.dielineAsset.findMany({ select: { productType: true, status: true, fileName: true, format: true, byteSize: true, widthMm: true, heightMm: true, validation: true, panelMap: true, mapConfirmedAt: true } });
  return DIELINE_PRODUCTS.map((p) => view(p, rows.find((r) => r.productType === p) ?? null));
}

export async function getDieline(productType: unknown): Promise<DielineAdminView> {
  const p = product(productType);
  const a = await prisma.dielineAsset.findUnique({ where: { productType: p }, select: { productType: true, status: true, fileName: true, format: true, byteSize: true, widthMm: true, heightMm: true, validation: true, panelMap: true, mapConfirmedAt: true } });
  return view(p, a);
}

function audit(tx: any, userId: string, action: any, productType: string, details: unknown) {
  return tx.auditLog.create({ data: { userId, action, resource: `dieline:${productType}`, details: details as any, ipAddress: 'unknown', userAgent: 'unknown', success: true } });
}

const B64 = /^[A-Za-z0-9+/]+={0,2}$/;
export async function uploadDieline(actorUserId: string, productType: unknown, body: { fileName?: unknown; contentBase64?: unknown }): Promise<DielineAdminView> {
  const p = product(productType);
  const b64 = typeof body.contentBase64 === 'string' ? body.contentBase64 : '';
  if (!b64 || b64.length % 4 !== 0 || !B64.test(b64)) throw new ValidationError('contentBase64 must be the file as base64');
  const bytes = Buffer.from(b64, 'base64');
  const report = validateDielineFile(body.fileName, bytes);
  if (!report.ok) {
    throw new ValidationError(`Dieline rejected, nothing was saved. ${report.errors.map((e) => e.message).join(' ')}`, { report });
  }
  const data = {
    fileName: String(body.fileName).trim(), format: report.format!, fileBytes: bytes, fileSha256: createHash('sha256').update(bytes).digest('hex'),
    byteSize: bytes.length, widthMm: report.widthMm!, heightMm: report.heightMm!, validation: report as any,
    // A new file can have different geometry: the old map and its confirmation no longer apply.
    status: 'DIELINE_PENDING' as const, panelMap: null as any, mapConfirmedAt: null, mapConfirmedBy: null, uploadedBy: actorUserId,
  };
  const saved = await prisma.$transaction(async (tx) => {
    const row = await tx.dielineAsset.upsert({ where: { productType: p }, create: { productType: p, ...data, panelMap: undefined }, update: data as any });
    await audit(tx, actorUserId, AuditAction.DIELINE_UPLOADED, p, { fileName: data.fileName, sha256: data.fileSha256, byteSize: data.byteSize, widthMm: report.widthMm, heightMm: report.heightMm });
    return row;
  });
  return view(p, saved);
}

async function load(p: string) {
  const a = await prisma.dielineAsset.findUnique({ where: { productType: p } });
  if (!a) throw new NotFoundError('No dieline uploaded for this product yet');
  return a;
}

export async function savePanelMap(actorUserId: string, productType: unknown, panels: unknown): Promise<DielineAdminView> {
  const p = product(productType);
  const a = await load(p);
  const checked = validatePanelMap(panels, { widthMm: Number(a.widthMm), heightMm: Number(a.heightMm) });
  if (!checked.ok) throw new ValidationError(`Panel map rejected, nothing was saved. ${checked.issues.slice(0, 5).map((i) => `${i.where}: ${i.message}`).join('; ')}`, { issues: checked.issues });
  const saved = await prisma.$transaction(async (tx) => {
    // Any edit drops the confirmation and sends the product back to pending.
    const row = await tx.dielineAsset.update({ where: { productType: p }, data: { panelMap: checked.value as any, status: 'DIELINE_PENDING', mapConfirmedAt: null, mapConfirmedBy: null } });
    await audit(tx, actorUserId, AuditAction.DIELINE_MAP_SAVED, p, { panels: checked.value, complete: checked.complete });
    return row;
  });
  return view(p, saved);
}

export async function confirmPanelMap(actorUserId: string, productType: unknown): Promise<DielineAdminView> {
  const p = product(productType);
  const a = await load(p);
  const validation = a.validation as unknown as DielineFileReport;
  if (!validation?.ok) throw new ValidationError('The uploaded file did not pass validation. Upload a valid dieline first.');
  const checked = validatePanelMap(a.panelMap ?? [], { widthMm: Number(a.widthMm), heightMm: Number(a.heightMm) });
  if (!checked.ok) throw new ValidationError('The saved panel map is invalid. Fix and save it first.', { issues: checked.issues });
  if (!checked.complete) throw new ValidationError(`The panel map is incomplete. Missing faces: ${checked.missingFaces.join(', ')}. Nothing was confirmed.`);
  const saved = await prisma.$transaction(async (tx) => {
    const row = await tx.dielineAsset.update({ where: { productType: p }, data: { status: 'READY', mapConfirmedAt: new Date(), mapConfirmedBy: actorUserId } });
    await audit(tx, actorUserId, AuditAction.DIELINE_CONFIRMED, p, { sha256: a.fileSha256 });
    return row;
  });
  return view(p, saved);
}

export async function getPreview(productType: unknown, render: DielinePreviewRenderer = renderBasicPreview): Promise<{ svg: string }> {
  const p = product(productType);
  const a = await load(p);
  const panels: PanelMapEntry[] = Array.isArray(a.panelMap) ? (a.panelMap as any) : [];
  const underlayDataUri = a.format === 'svg' ? `data:image/svg+xml;base64,${Buffer.from(a.fileBytes).toString('base64')}` : null;
  return render({ blankWidthMm: Number(a.widthMm), blankHeightMm: Number(a.heightMm), underlayDataUri, panels });
}

/**
 * The uploaded dieline for the print export (any status; the export decides). Returns null when the
 * product has none. Includes the stored bytes so the export can re-check the file hash.
 */
export async function getUploadedDielineForExport(productType: string): Promise<import('../print-export/uploaded-dieline').UploadedDielineExport | null> {
  if (!isDielineProduct(productType)) return null;
  const a = await prisma.dielineAsset.findUnique({ where: { productType } });
  if (!a) return null;
  return {
    productType, status: a.status, fileOk: !!(a.validation as any)?.ok, mapConfirmed: !!a.mapConfirmedAt,
    fileName: a.fileName, format: a.format, fileSha256: a.fileSha256, fileBytes: a.fileBytes,
    widthMm: Number(a.widthMm), heightMm: Number(a.heightMm), panels: Array.isArray(a.panelMap) ? (a.panelMap as any) : [],
  };
}
