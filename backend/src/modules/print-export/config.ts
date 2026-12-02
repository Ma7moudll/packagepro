import path from 'path';

/** All print-export knobs in one place. Nothing here is a manufacturing fact unless marked. */
export const PX_PER_MM = 3; // editor workspace px per mm (frontend/lib/editor/geometry/units.ts, AD-4)

export interface PrintExportOptions {
  bleedMm: number;
  cropMarks: boolean;
  cropMarkLengthMm: number;
  /** Gap between the trim edge and the start of a crop mark. Defaults to the bleed. */
  cropMarkOffsetMm: number;
  /** Optional slug line (job id, product, date), outlined like all text. */
  slug: boolean;
  /** Assumed safe margin from a face edge for text. Not a printer value. */
  safeMarginMm: number;
  iccProfilePath: string | null;
  fontDir: string;
}

export function loadOptions(overrides: Partial<PrintExportOptions> = {}): PrintExportOptions {
  const num = (v: string | undefined, d: number) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
  const bleedMm = overrides.bleedMm ?? num(process.env.PRINT_BLEED_MM, 3);
  return {
    bleedMm,
    cropMarks: overrides.cropMarks ?? (process.env.PRINT_CROP_MARKS ?? 'true') !== 'false',
    cropMarkLengthMm: overrides.cropMarkLengthMm ?? num(process.env.PRINT_CROP_MARK_LENGTH_MM, 5),
    cropMarkOffsetMm: overrides.cropMarkOffsetMm ?? num(process.env.PRINT_CROP_MARK_OFFSET_MM, bleedMm),
    slug: overrides.slug ?? true,
    safeMarginMm: overrides.safeMarginMm ?? num(process.env.PRINT_SAFE_MARGIN_MM, 3),
    iccProfilePath: overrides.iccProfilePath !== undefined ? overrides.iccProfilePath : (process.env.ICC_PROFILE_PATH || null),
    fontDir: overrides.fontDir ?? process.env.PRINT_FONT_DIR ?? path.resolve(__dirname, '../../../assets/fonts'),
  };
}

/**
 * Board thickness per product, mm. These are the UNREVIEWED ASSUMPTIONS from
 * frontend/lib/dieline-gen/render-prototype-assumptions.md, not factory values.
 * Override per deploy with PRINT_BOARD_THICKNESS_JSON='{"mailer_box":1.8}'.
 */
export const DEFAULT_BOARD_THICKNESS_MM: Record<string, number> = {
  mailer_box: 1.5,
  shipping_box: 2,
  pizza_box: 1.5,
  folding_carton: 1.5,
  rigid_box: 2,
};

export function boardThicknessMm(productType: string): { value: number; source: 'env' | 'default-assumption' } {
  const raw = process.env.PRINT_BOARD_THICKNESS_JSON;
  if (raw) {
    try {
      const v = (JSON.parse(raw) as Record<string, unknown>)[productType];
      if (typeof v === 'number' && v > 0 && v <= 20) return { value: v, source: 'env' };
    } catch { /* fall through to the default */ }
  }
  const d = DEFAULT_BOARD_THICKNESS_MM[productType];
  if (d === undefined) throw new Error(`no board thickness configured for ${productType}`);
  return { value: d, source: 'default-assumption' };
}

export type ExportSupport =
  | { status: 'supported_by_assumption'; dielineType: string; panelMap: boolean }
  | { status: 'export_blocked'; reason: 'dieline_pending'; message: string };

/** The five products the catalogue marks production-dieline "supported" (docs/CURRENT_CAPABILITIES.md). */
const SUPPORTED: Record<string, string> = {
  mailer_box: 'mailer',
  shipping_box: 'rsc',
  pizza_box: 'pizza',
  folding_carton: 'tuck',
  rigid_box: 'rigid',
};
/** Products whose editor-face to dieline-panel map is written and tested. Grows as products are wired. */
const PANEL_MAP_READY = new Set(['mailer_box']);

export function exportSupport(productType: string): ExportSupport {
  const dielineType = SUPPORTED[productType];
  if (!dielineType) {
    return {
      status: 'export_blocked',
      reason: 'dieline_pending',
      message: `Print export is not available for "${productType}" yet: its production dieline has not been supplied or verified (dieline_pending). Designs for this product cannot be sent to print from the editor.`,
    };
  }
  return { status: 'supported_by_assumption', dielineType, panelMap: PANEL_MAP_READY.has(productType) };
}
