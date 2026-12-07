// T227m — batch-2 preparation gate. DRAFT / LOCAL.
//
// The T225m readiness study named a second batch of deferred
// products — the 14 with a curated draft library entry that
// still needed a preview route or panel/template wiring
// (4 carton variants, 6 rigid variants, 2 mailer variants,
// 2 tubes) — plus paper_bag, which joins under the draft model
// with its recorded M8 gusset limit carried as a stated limit
// on the canonical/print path (see the study and
// backend/prisma/seed.ts: non-rectangular gusset authoring is
// unsafe in M8, spec §14; the print path stays fail-closed for
// it, as for all 15).
//
// This module is the ONLY switch for that preparation, and it
// is a SEPARATE gate from batch 1's (lib/editor/batch1-prep.ts,
// NEXT_PUBLIC_BATCH1_PREP): the reviewer decided batch 2 gets
// its own gate so each batch can be reviewed and approved
// independently. It follows the same established preview-flags
// pattern: a build-time environment variable, default OFF,
// with a test override. There is no settings UI and no store
// field for it. Neither gate implies the other: batch 1's set
// and behaviour are unchanged by this module, and this batch's
// wiring consults only this gate (plus, on shared surfaces,
// batch 1's own resolver for batch 1's own products).
//
// HARD BOUNDARY — what this gate is NOT:
//  - It never un-defers anything. shared/catalog/products.ts is
//    untouched: readiness.dieline stays "deferred" for all 50
//    deferred products, supportReason / pricing are unchanged,
//    and a test pins a digest of the whole catalogue.
//  - With the gate OFF (the shipped state), every consumer of
//    this module behaves exactly as it did before T227m: the
//    product page's dieline panel shows the deferred
//    placeholder, the editor shows the deferred placeholder,
//    the template download is unavailable with the catalogue's
//    recorded reason, and preview coverage is exactly the
//    base's (the 11 flag-gated batch-2 products stay unrouted,
//    as their per-family preview flags remain off).
//  - With the gate ON (review builds only), the 15 prepared
//    products surface their EXISTING draft library dieline —
//    through the surfaces' own draft states (the product page
//    panel's "draft" decision and its "Draft dieline" chip; the
//    editor's prepared view carries the same label) — and the
//    11 of them whose 3D route sits behind a per-family preview
//    flag are routed to that flag's family FOR THESE PRODUCTS
//    ONLY (the family flags themselves are not flipped, and no
//    other product's coverage changes). The draft library's
//    outputs are PROPOSED-value drafts (see the library
//    header): nothing here presents them as
//    production-confirmed, and the print path is untouched —
//    it stays fail-closed for these products (no M8 blueprint
//    exists for any of them).
//
// Pricing is NOT wired through this gate at all: the quote
// policy is catalogue-driven and unchanged — paper_bag keeps
// its existing instant-price basis ("estimated"), the other 14
// stay QUOTE_REQUIRED through the managed flow.

import {
  getCatalogueProduct,
  getCatalogueProductBySlug,
  type CatalogueProduct,
} from "../../../shared/catalog/products.ts"
// Type-only: product-preview-coverage.ts value-imports
// batch2PreviewFamily from this module, so a value import of
// PreviewFamily from it would close a module cycle. `import type`
// is erased at compile time — no runtime cycle, no emitted code.
import type { PreviewFamily } from "./product-preview-coverage.ts"

/** The T225m batch-2 set (14) + paper_bag. */
export const BATCH2_PREPARED_PRODUCT_IDS = [
  "snap_lock_box",
  "auto_bottom_box",
  "bottle_box",
  "pillow_box",
  "rigid_jewellery_box",
  "rigid_cosmetic_box",
  "rigid_wine_box",
  "rigid_flower_box",
  "rigid_shirt_box",
  "gift_box",
  "ecommerce_mailer_box",
  "christmas_gift_box",
  "tube",
  "tube_metal_lid",
  "paper_bag",
] as const

let prepOverride: boolean | null = null

export function batch2PrepEnabled(): boolean {
  if (prepOverride !== null) return prepOverride
  return typeof process !== "undefined" && process.env?.NEXT_PUBLIC_BATCH2_PREP === "1"
}

export function setBatch2PrepForTests(value: boolean | null): void {
  prepOverride = value
}

/** True only when the gate is ON and the catalogue id is in the batch-2 set. */
export function isBatch2PreparedProductId(id: string | undefined | null): boolean {
  return (
    batch2PrepEnabled() &&
    !!id &&
    (BATCH2_PREPARED_PRODUCT_IDS as readonly string[]).includes(id)
  )
}

/**
 * Resolve an editor/storefront slug to its catalogue product
 * when — and only when — that product is batch-2 prepared under
 * the gate. Returns undefined with the gate OFF, for unknown
 * slugs, and for every product outside the batch-2 set, so
 * callers can use it as a pure addition over their existing
 * deferred handling.
 */
export function batch2PreparedProductBySlug(
  slug: string | undefined | null,
): CatalogueProduct | undefined {
  if (!batch2PrepEnabled() || !slug) return undefined
  const product = getCatalogueProductBySlug(slug)
  return product && isBatch2PreparedProductId(product.id) ? product : undefined
}

/**
 * Preview flips for the batch-2 products whose 3D route sits
 * behind a per-family preview flag at default flags (see
 * lib/editor/preview-flags.ts): product id → the family that
 * product's own family flag would route it to. The map is
 * keyed by product id and derived FROM the prepared set, so a
 * product dropped from BATCH2_PREPARED_PRODUCT_IDS loses its
 * flip with its prepared status. The other four batch-2
 * products (gift_box, paper_bag, tube, tube_metal_lid) already
 * route by default and appear in neither this map nor any
 * flag: they need no flip.
 */
const BATCH2_PREVIEW_FLIP_FAMILY: Record<string, PreviewFamily> = {
  snap_lock_box: "snaplock",
  auto_bottom_box: "autobottom",
  bottle_box: "snaplock",
  pillow_box: "pillow",
  rigid_jewellery_box: "rigid",
  rigid_cosmetic_box: "rigid",
  rigid_wine_box: "rigid",
  rigid_flower_box: "rigid",
  rigid_shirt_box: "rigid",
  ecommerce_mailer_box: "mailer",
  christmas_gift_box: "mailer",
}

/**
 * The preview family the batch-2 gate routes a normalized
 * box type to, or undefined. Returns a family ONLY when the
 * gate is ON and the type belongs to a batch-2 prepared
 * product whose route is flag-gated at default flags.
 * lib/editor/product-preview-coverage.ts consults this as a
 * fallback after its own routes and family flags, so with the
 * gate OFF coverage is exactly the base's, and with the gate
 * ON only these products' coverage changes.
 */
export function batch2PreviewFamily(normalizedType: string | undefined | null): PreviewFamily | undefined {
  if (!batch2PrepEnabled() || !normalizedType) return undefined
  for (const id of BATCH2_PREPARED_PRODUCT_IDS) {
    const family = BATCH2_PREVIEW_FLIP_FAMILY[id]
    if (!family) continue
    const product = getCatalogueProduct(id)
    if (product && product.boxType.toLowerCase().replace(/_/g, "-") === normalizedType) {
      return family
    }
  }
  return undefined
}
