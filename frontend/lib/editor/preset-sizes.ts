import type { CatalogProductDetail } from "../../../shared/types/index.ts"
import type { DesignCoreState } from "./state/types.ts"
import {
  productDimensionEdit,
  type nativeDimension,
} from "./product-configuration.ts"

/**
 * Q5 — in-editor preset sizes.
 *
 * The product page's presets are the backend product's `baseSizes`
 * (seed: backend/prisma/seed.ts CATALOG_PRODUCTS[].sizes), returned
 * by GET /catalog/:slug — the same payload the product page consumes
 * through catalogApi.detail. The editor's EditorConfig carries no
 * sizes, so the sidebar fetches that detail and this module converts
 * it. Sizes are NEVER invented here: a size exists in the editor
 * exactly when the product's own detail lists it.
 *
 * baseSizes are expressed in the detail's `sizeUnit`; the editor's
 * model dimensions are mm. The factor table is the one
 * preset-catalog-quote.ts already uses for the same conversion.
 * Converted values are rounded to 3 decimals (sub-micron precision
 * is meaningless for packaging and keeps 15.3 cm === 153 mm exact).
 */
const UNIT_TO_MM: Record<string, number> = { mm: 1, cm: 10, inch: 25.4 }

export interface PresetSize {
  code: string
  name: string
  dimensions: { length: number; width: number; height: number }
}

const round3 = (v: number) => Math.round(v * 1000) / 1000

export function presetSizesMm(
  detail: Pick<CatalogProductDetail, "baseSizes" | "sizeUnit"> | null | undefined,
): PresetSize[] {
  if (!detail) return []
  const factor = UNIT_TO_MM[detail.sizeUnit]
  if (!factor) return []
  const out: PresetSize[] = []
  for (const size of detail.baseSizes ?? []) {
    const dimensions = {
      length: round3(Number(size.length) * factor),
      width: round3(Number(size.width) * factor),
      height: round3(Number(size.height) * factor),
    }
    if (
      [dimensions.length, dimensions.width, dimensions.height].every(
        (v) => Number.isFinite(v) && v > 0,
      )
    ) {
      out.push({ code: size.code, name: size.name, dimensions })
    }
  }
  return out
}

/**
 * The preset row renders only for a real preset list. The 55
 * catalogue-derived products carry exactly one baseSize — a synthetic
 * entry holding the product's default dimensions under the product's
 * own name — which is the state the editor already initialises to,
 * not a preset choice. Two or more entries is a genuine list (the
 * seeded products carry 3–4).
 */
export function presetSizesVisible(list: readonly PresetSize[]): boolean {
  return list.length >= 2
}

/**
 * Apply a preset through the SAME dimension-edit path as typing:
 * productDimensionEdit composed once per axis the product
 * configuration exposes (typing can only edit exposed axes, and the
 * per-axis couplings in productDimensionChange — tube diameter sync,
 * circle-label diameter sync — only fire for their own key). The
 * composition runs inside ONE applyCoreState commit in the caller,
 * so a pick is a single undo step whose final state (dimensions +
 * resynced canvas extent) is identical to typing the same values.
 */
export function applyPresetSize(
  core: DesignCoreState,
  preset: PresetSize,
  keys: readonly nativeDimension["key"][],
): DesignCoreState {
  let next = core
  for (const key of keys) {
    const value = preset.dimensions[key]
    if (Number.isFinite(value)) next = productDimensionEdit(next, key, value)
  }
  return next
}

/** True when the design already sits exactly on the preset. */
export function presetMatchesDimensions(
  preset: PresetSize,
  dimensions: { length: number; width: number; height: number },
): boolean {
  return (["length", "width", "height"] as const).every(
    (axis) => Math.abs(preset.dimensions[axis] - dimensions[axis]) < 0.01,
  )
}
