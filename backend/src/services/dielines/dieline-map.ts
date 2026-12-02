/**
 * Panel map for an uploaded dieline: which region of the blank (mm, origin top-left, y down) is
 * which face of the box, and how that face is turned. Pure validation plus the export gate.
 * The map is the admin's CLAIM about the dieline. It becomes usable only when confirmed.
 */
export const DIELINE_PRODUCTS = ['mailer_box', 'shipping_box', 'pizza_box', 'folding_carton', 'rigid_box'] as const;
export type DielineProduct = (typeof DIELINE_PRODUCTS)[number];
/** Editor face ids (same ids as the editor and print export use). */
export const FACE_IDS = ['top', 'bottom', 'front', 'back', 'left', 'right'] as const;
export const PANEL_KINDS = ['lid', 'wall', 'side', 'bottom', 'flap'] as const;
export const ROTATIONS = [0, 90, 180, 270] as const;
export const MIRRORS = ['none', 'horizontal', 'vertical'] as const;

export interface PanelMapEntry {
  faceId: (typeof FACE_IDS)[number];
  kind: (typeof PANEL_KINDS)[number];
  rotation: (typeof ROTATIONS)[number];
  mirror: (typeof MIRRORS)[number];
  /** Region of the blank in mm. */
  x: number; y: number; w: number; h: number;
}
export interface MapIssue { where: string; message: string }

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function isDielineProduct(v: unknown): v is DielineProduct {
  return typeof v === 'string' && (DIELINE_PRODUCTS as readonly string[]).includes(v);
}

/** Parse + check. `blank` is the validated file size. Partial maps are allowed (saved as a draft). */
export function validatePanelMap(input: unknown, blank: { widthMm: number; heightMm: number }): { ok: true; value: PanelMapEntry[]; complete: boolean; missingFaces: string[] } | { ok: false; issues: MapIssue[] } {
  const issues: MapIssue[] = [];
  if (!Array.isArray(input)) return { ok: false, issues: [{ where: 'panels', message: 'panels must be a list' }] };
  if (input.length > FACE_IDS.length) issues.push({ where: 'panels', message: `at most ${FACE_IDS.length} panels` });
  const out: PanelMapEntry[] = [];
  const seen = new Set<string>();
  input.slice(0, FACE_IDS.length).forEach((raw: any, i) => {
    const where = `panels[${i}]`;
    if (!raw || typeof raw !== 'object') { issues.push({ where, message: 'must be an object' }); return; }
    const { faceId, kind, rotation, mirror, x, y, w, h } = raw;
    if (!(FACE_IDS as readonly unknown[]).includes(faceId)) { issues.push({ where: `${where}.faceId`, message: `must be one of ${FACE_IDS.join(', ')}` }); return; }
    if (seen.has(faceId)) issues.push({ where: `${where}.faceId`, message: `face "${faceId}" is mapped twice` });
    seen.add(faceId);
    if (!(PANEL_KINDS as readonly unknown[]).includes(kind)) issues.push({ where: `${where}.kind`, message: `must be one of ${PANEL_KINDS.join(', ')}` });
    if (!(ROTATIONS as readonly unknown[]).includes(rotation)) issues.push({ where: `${where}.rotation`, message: 'must be 0, 90, 180 or 270' });
    if (!(MIRRORS as readonly unknown[]).includes(mirror)) issues.push({ where: `${where}.mirror`, message: 'must be none, horizontal or vertical' });
    if (![x, y, w, h].every(finite)) { issues.push({ where, message: 'x, y, w, h must be numbers (mm)' }); return; }
    if (w < 5 || h < 5) issues.push({ where, message: 'a panel must be at least 5 mm wide and high' });
    const tol = 0.01;
    if (x < -tol || y < -tol || x + w > blank.widthMm + tol || y + h > blank.heightMm + tol) {
      issues.push({ where, message: `the region is outside the blank (${blank.widthMm.toFixed(1)} x ${blank.heightMm.toFixed(1)} mm)` });
    }
    out.push({ faceId, kind, rotation, mirror, x, y, w, h });
  });
  for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
    const a = out[i], b = out[j];
    const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (ox > 0.01 && oy > 0.01) issues.push({ where: 'panels', message: `"${a.faceId}" and "${b.faceId}" overlap` });
  }
  if (issues.length) return { ok: false, issues };
  const missingFaces = FACE_IDS.filter((f) => !seen.has(f));
  return { ok: true, value: out, complete: missingFaces.length === 0, missingFaces };
}

export type DielineStatusName = 'DIELINE_PENDING' | 'READY';
export interface AssetForGate { status: DielineStatusName; fileOk: boolean; mapConfirmed: boolean }
export type UploadedDielineGate = { export: 'locked'; reason: 'no_dieline' | 'dieline_pending' | 'map_not_confirmed' } | { export: 'unlocked_for_uploaded_dieline' };

/**
 * Whether an uploaded dieline may be used for export. Locked unless the file passed validation,
 * the map was confirmed and the status is READY. NOT wired into the print export yet.
 */
export function uploadedDielineGate(asset: AssetForGate | null): UploadedDielineGate {
  if (!asset) return { export: 'locked', reason: 'no_dieline' };
  if (!asset.fileOk || asset.status !== 'READY') return { export: 'locked', reason: 'dieline_pending' };
  if (!asset.mapConfirmed) return { export: 'locked', reason: 'map_not_confirmed' };
  return { export: 'unlocked_for_uploaded_dieline' };
}
