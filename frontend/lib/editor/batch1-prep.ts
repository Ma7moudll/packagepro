// T226m — batch-1 preparation gate. DRAFT / LOCAL.
//
// The T225m readiness study named a first batch of 11 deferred
// products (7 flat sheet goods + 4 mailer bags) that can be
// PREPARED for per-product review using only material that
// already exists in the repo: every one of the 11 already routes
// a 3D preview family by default and already has a curated draft
// entry in the dieline library (lib/dieline-gen/library.ts).
//
// This module is the ONLY switch for that preparation, and it
// follows the established preview-flags pattern
// (lib/editor/preview-flags.ts): a build-time environment
// variable, default OFF, with a test override. There is no
// settings UI and no store field for it.
//
// HARD BOUNDARY — what this gate is NOT:
//  - It never un-defers anything. shared/catalog/products.ts is
//    untouched: readiness.dieline stays "deferred" for all 50
//    deferred products, supportReason / pricing are unchanged,
//    and a test pins a digest of the whole catalogue.
//  - With the gate OFF (the shipped state), every consumer of
//    this module behaves exactly as it did before T226m: the
//    product page's dieline panel shows the deferred
//    placeholder, the editor shows the deferred placeholder,
//    and the template download is unavailable with the
//    catalogue's recorded reason.
//  - With the gate ON (review builds only), the 11 prepared
//    products surface their EXISTING draft library dieline —
//    through the surfaces' own draft states (the product page
//    panel's "draft" decision and its "Draft dieline" chip; the
//    editor's prepared view carries the same label). The draft
//    library's outputs are PROPOSED-value drafts (see the
//    library header): nothing here presents them as
//    production-confirmed, and the print path is untouched —
//    it stays fail-closed for these products (no M8 blueprint
//    exists for any of them).
//
// Pricing is NOT wired through this gate at all: the quote
// policy is catalogue-driven and unchanged — poly_mailer_bag
// keeps its existing instant-price basis ("estimated"), the
// other 10 stay QUOTE_REQUIRED through the managed flow.

import {
  getCatalogueProductBySlug,
  type CatalogueProduct,
} from "../../../shared/catalog/products.ts"

/** The T225m batch-1 set: 7 flat sheet goods + 4 mailer bags. */
export const BATCH1_PREPARED_PRODUCT_IDS = [
  "business_card",
  "loyalty_card",
  "thank_you_card",
  "menu_card",
  "tissue_paper",
  "packing_paper",
  "labels_sheet",
  "paper_mailer_bag",
  "poly_mailer_bag",
  "bio_poly_mailer_bag",
  "frosted_ziplock_bag",
] as const

let prepOverride: boolean | null = null

export function batch1PrepEnabled(): boolean {
  if (prepOverride !== null) return prepOverride
  return typeof process !== "undefined" && process.env?.NEXT_PUBLIC_BATCH1_PREP === "1"
}

export function setBatch1PrepForTests(value: boolean | null): void {
  prepOverride = value
}

/** True only when the gate is ON and the catalogue id is in the batch-1 set. */
export function isBatch1PreparedProductId(id: string | undefined | null): boolean {
  return (
    batch1PrepEnabled() &&
    !!id &&
    (BATCH1_PREPARED_PRODUCT_IDS as readonly string[]).includes(id)
  )
}

/**
 * Resolve an editor/storefront slug to its catalogue product
 * when — and only when — that product is batch-1 prepared under
 * the gate. Returns undefined with the gate OFF, for unknown
 * slugs, and for every product outside the batch-1 set, so
 * callers can use it as a pure addition over their existing
 * deferred handling.
 */
export function batch1PreparedProductBySlug(
  slug: string | undefined | null,
): CatalogueProduct | undefined {
  if (!batch1PrepEnabled() || !slug) return undefined
  const product = getCatalogueProductBySlug(slug)
  return product && isBatch1PreparedProductId(product.id) ? product : undefined
}
