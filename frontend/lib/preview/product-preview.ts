/**
 * T202m — storefront product previews: the single decision point
 * for whether a catalogue product gets a REAL rendered preview or
 * an honest placeholder, shared by the catalogue cards (patch a),
 * the product page (patch b) and the sticky editor CTA (patch c).
 *
 * Honesty contract (no fake renders, ever):
 *  - A product renders ONLY when the editor's own preview routing
 *    (lib/editor/product-preview-coverage.ts) routes its box type
 *    to a real 3D model family — exactly the test the editor's
 *    getBoxModel applies. No routed family means the editor itself
 *    would show its unsupported-preview placeholder, so the
 *    storefront shows a labelled placeholder too.
 *  - The render inputs are the product's catalogue default
 *    dimensions (shared/catalog/products.ts) and a kraft material
 *    by default (the picker product's kraft material code where it
 *    declares one).
 *  - The dieline panel (patch b) shows real geometry ONLY for
 *    products whose catalogue readiness.dieline is "supported";
 *    every deferred product gets the placeholder state. (26
 *    deferred products do have a draft library dieline in
 *    lib/dieline-gen/library.ts — whether to surface those,
 *    labelled as drafts, is a reviewer decision recorded in the
 *    T202m report; this module follows the brief's rule until
 *    that decision lands.)
 *    T226m records the gated first step of that surfacing: the
 *    11 batch-1 products (T225m study) resolve the same "draft"
 *    decision while the default-OFF preparation gate
 *    (lib/editor/batch1-prep.ts) is on in a review build. The
 *    shipped default still returns the placeholder for every
 *    deferred product, and no catalogue data changed.
 *    T227m adds the second step on the same terms: the 15
 *    batch-2 products resolve the same "draft" decision under
 *    their own separate default-OFF gate
 *    (lib/editor/batch2-prep.ts). The shipped default is
 *    unchanged.
 *
 * This module is pure (no React, no three.js) so the unit tests
 * exercise the real decisions in plain node.
 */
import {
  CATALOGUE_CANDIDATE_MATERIALS,
  getCatalogueProduct,
  getCatalogueProductBySlug,
  type CatalogueProduct,
} from "../../../shared/catalog/products.ts"
import { productPreviewCoverage } from "../editor/product-preview-coverage.ts"
import { isBatch1PreparedProductId } from "../editor/batch1-prep.ts"
import { isBatch2PreparedProductId } from "../editor/batch2-prep.ts"
import {
  generateCatalogueDieline,
} from "../dieline-gen/library.ts"
import { renderDielineSvg } from "../dieline-gen/index.ts"

export interface PreviewDimensions {
  length: number
  width: number
  height: number
}

export type CardPreviewDecision =
  | {
      kind: "render"
      product: CatalogueProduct
      /** Editor model key (kebab-case), as DesignCanvas3D passes it. */
      modelType: string
      /** Routed preview family — proof a real editor model exists. */
      family: string
      dimensions: PreviewDimensions
      /** Kraft-first material code from the picker product data. */
      material: string
    }
  | {
      kind: "placeholder"
      product?: CatalogueProduct
      reason: "no-catalogue-entry" | "no-3d-model"
    }

/**
 * Kraft by default: the product's kraft candidate material where
 * its catalogue candidate list (shared/catalog/products.ts —
 * verbatim from the editor picker data) declares one; otherwise
 * its first declared candidate (a product that declares no kraft
 * material is never rendered in an invented one); otherwise the
 * seed's family fallback (box → cardboard-kraft, bag → kraft,
 * label → paper).
 */
export function defaultPreviewMaterial(product: CatalogueProduct): string {
  const materials = CATALOGUE_CANDIDATE_MATERIALS[product.id] ?? []
  const kraft = materials.find(
    (m) => m.toLowerCase().includes("kraft") && !m.toLowerCase().includes("white"),
  )
  if (kraft) return kraft
  if (materials[0]) return materials[0]
  return product.pricingFamily === "box"
    ? "cardboard-kraft"
    : product.pricingFamily === "bag"
      ? "kraft"
      : "paper"
}

/**
 * The catalogue-card decision for a storefront product slug.
 * "render" is returned only for products the editor itself can
 * model in 3D today (coverage-routed family).
 */
export function resolveCardPreview(slug: string): CardPreviewDecision {
  const product = getCatalogueProductBySlug(slug)
  if (!product) return { kind: "placeholder", reason: "no-catalogue-entry" }
  const coverage = productPreviewCoverage(product.boxType)
  if (!coverage.family) {
    return { kind: "placeholder", product, reason: "no-3d-model" }
  }
  return {
    kind: "render",
    product,
    modelType: product.boxType,
    family: coverage.family,
    dimensions: { ...product.defaultDimensions },
    material: defaultPreviewMaterial(product),
  }
}

/** Stable cache key for a rendered still of one product. */
export function previewStillKey(decision: Extract<CardPreviewDecision, { kind: "render" }>): string {
  const d = decision.dimensions
  return `${decision.product.id}|${d.length}x${d.width}x${d.height}|${decision.material}`
}

export type DielinePanelDecision =
  | {
      kind: "draft"
      product: CatalogueProduct
      /** Real generator output (lib/dieline-gen) at catalogue defaults. */
      svg: string
      dimensions: PreviewDimensions
    }
  | {
      kind: "placeholder"
      product?: CatalogueProduct
      reason: "no-catalogue-entry" | "dieline-deferred" | "dieline-unavailable"
      /** The catalogue's own recorded reason, where one exists. */
      supportReason?: string
    }

/**
 * The product page's 2D (dieline) decision. Real geometry only
 * where readiness.dieline is "supported" AND the dieline library
 * covers the product; the SVG is the library generator's own
 * output at the catalogue default dimensions, labelled as a
 * draft (the library layer's own status for its output).
 */
export function resolveDielinePanel(slug: string): DielinePanelDecision {
  const product = getCatalogueProductBySlug(slug)
  if (!product) return { kind: "placeholder", reason: "no-catalogue-entry" }
  // T226m: a deferred product resolves its draft ONLY when it is
  // in the batch-1 prepared set AND the preparation gate is on
  // (lib/editor/batch1-prep.ts, default off). The catalogue data
  // is untouched — readiness stays "deferred" — and the decision
  // produced is this function's own "draft" state, labelled with
  // the library's own draft status by the panel. With the gate
  // off this branch is unreachable and the placeholder below is
  // returned exactly as before.
  // T227m: the batch-2 prepared set resolves the same way under
  // its OWN separate gate (lib/editor/batch2-prep.ts, default
  // off). The two gates are independent: either one prepares
  // only its own set, and with both off the placeholder below is
  // returned exactly as before.
  if (
    product.readiness.dieline !== "supported" &&
    !isBatch1PreparedProductId(product.id) &&
    !isBatch2PreparedProductId(product.id)
  ) {
    return {
      kind: "placeholder",
      product,
      reason: "dieline-deferred",
      supportReason: product.supportReason,
    }
  }
  try {
    const dieline = generateCatalogueDieline(product.id)
    return {
      kind: "draft",
      product,
      svg: renderDielineSvg(dieline),
      dimensions: { ...product.defaultDimensions },
    }
  } catch {
    return {
      kind: "placeholder",
      product,
      reason: "dieline-unavailable",
      supportReason: product.supportReason,
    }
  }
}

/** Catalogue lookup by canonical id (patch b/c convenience). */
export function catalogueProductById(id: string): CatalogueProduct | undefined {
  return getCatalogueProduct(id)
}

/**
 * T202m (c) — the editor entry href for a product, in exactly
 * the shape the product page's existing "Design in the editor"
 * button has always built (`/editor?product=<slug>&qty=<n>`):
 * the editor opens with the product preselected.
 */
export function editorHrefForProduct(slug: string, quantity?: number): string {
  return quantity === undefined
    ? `/editor?product=${slug}`
    : `/editor?product=${slug}&qty=${quantity}`
}

/**
 * Storefront labels for the preview surfaces. These live here —
 * NOT in lib/catalog/catalog-strings.ts — because that table is
 * pinned byte-for-byte by tests/catalog-strings-t107.test.ts to
 * the literals of the pages it was extracted from; new surfaces
 * carry their own labels (the simple-flow labels set the
 * precedent). "Preview" reuses the editor simple-flow wording
 * verbatim (en "Preview" / ar "معاينة"); "Draft dieline" names
 * the dieline library's own status for its output. The Arabic
 * for "Draft dieline" is a suggestion for the reviewer's
 * Arabic pass.
 */
export const PREVIEW_LABELS = {
  preview: { en: "Preview", ar: "معاينة" },
  draftDieline: { en: "Draft dieline", ar: "قالب قص تجريبي" },
} as const

export function previewLabelText(
  key: keyof typeof PREVIEW_LABELS,
  language: string,
): string {
  return PREVIEW_LABELS[key][language === "ar" ? "ar" : "en"]
}
