// Batch T69 S0 — the simple-flow → catalogue-quote mapper
// (design: T68 §2/S0). Pure functions, no UI: the flow's state
// (editor product id, mm dimensions, flow material code, print
// side) becomes a CatalogQuoteRequest for POST /catalog/:slug/quote
// (frontend/lib/api/catalog.ts). Every mapping used here already
// exists somewhere in the tree; this module only gathers them:
//  - product identity, slug, pricing family, MOQ and readiness
//    come from the shared catalogue, resolved with the same
//    fallback chain as lib/editor/quote-policy.ts;
//  - the priced material code is the flow material's editorCode
//    (the flow codes are look ids: in particular the Egyptian-
//    white flow code is not a rate-card code anywhere in the
//    backend, while its editorCode, corrugated-white, is);
//  - print sides use the catalogue vocabulary (outside_only /
//    inside_outside, as on product variants).
// Quote-required products are refused here with FlowQuoteRequired,
// mirroring the server's own readiness refusal in quoteCatalog, so
// the flow never displays a computed price for them. Unknown
// products, materials and print sides throw — a guessed mapping
// would price the wrong thing.

import {
  getCatalogueProduct,
  getCatalogueProductByBoxType,
  getCatalogueProductBySlug,
  canonicalEditorType,
} from "../../../shared/catalog/products.ts"
import type { CatalogQuoteRequest } from "../../../shared/types/index.ts"
import { FLOW_MATERIALS, type FlowState } from "./simple-flow.ts"

export class FlowQuoteRequired extends Error {
  constructor(productId: string) {
    super(`Product "${productId}" is quote-required and has no priced path`)
    this.name = "FlowQuoteRequired"
  }
}

export interface FlowProductResolution {
  /** Storefront slug for POST /catalog/:slug/quote. */
  slug: string
  /** Backend catalogue row id (for the cart line, T68 S3). */
  productId: string
  /** Pricing-engine family; also the cart item's productType. */
  productType: "box" | "bag" | "label"
  moq: number
  quoteRequired: boolean
}

export function resolveFlowProduct(productId: string): FlowProductResolution | null {
  const key = productId.toLowerCase().replace(/_/g, "-")
  const product =
    getCatalogueProduct(canonicalEditorType(productId)) ||
    getCatalogueProductByBoxType(key) ||
    getCatalogueProductBySlug(key)
  if (!product) return null
  return {
    slug: product.slug,
    productId: product.productId,
    productType: product.pricingFamily,
    moq: product.moq,
    quoteRequired: product.readiness.pricing === "quote_required",
  }
}

export interface FlowCartItem {
  productType: "box" | "bag" | "label"
  productId: string
  quantity: number
  dimensions: { length: number; width: number; height: number; unit: "mm" }
  materialCode: string
  config: Record<string, string>
}

// Batch T72 S3 — the add-to-cart payload for a flow line. The
// configuration is attached; a price never is (the cart re-prices
// server-side, and after the T72 cart fix it re-prices through
// this same catalogue engine). A flow line has no variant (custom
// dimensions) and no design session (no design exists), so neither
// key is present. The same refusals as the quote builder apply: a
// quote-required or unknown configuration cannot become a cart
// line through the flow.
export function buildFlowCartItem(state: FlowState, quantity: number): FlowCartItem {
  const quote = buildFlowQuoteRequest(state, quantity)
  return {
    productType: quote.productType,
    productId: quote.productId,
    quantity,
    dimensions: quote.body.dimensions as FlowCartItem["dimensions"],
    materialCode: quote.body.config?.material ?? "",
    config: quote.body.config ?? {},
  }
}

export interface FlowQuote {
  slug: string
  productId: string
  productType: "box" | "bag" | "label"
  body: CatalogQuoteRequest
}

export function buildFlowQuoteRequest(state: FlowState, quantity: number): FlowQuote {
  const resolution = resolveFlowProduct(state.productId)
  if (!resolution) throw new Error(`Unknown product "${state.productId}"`)
  if (resolution.quoteRequired) throw new FlowQuoteRequired(state.productId)
  const material = FLOW_MATERIALS.find((m) => m.code === state.materialCode)
  if (!material) throw new Error(`Unknown material "${state.materialCode}"`)
  const printSides =
    state.printSide === "outside" ? "outside_only" : state.printSide === "both" ? "inside_outside" : undefined
  if (!printSides) throw new Error(`Unknown print side "${state.printSide}"`)
  if (!Number.isInteger(quantity) || quantity < 1) {
    throw new Error(`A whole-number quantity of at least 1 is required (got ${quantity})`)
  }
  return {
    slug: resolution.slug,
    productId: resolution.productId,
    productType: resolution.productType,
    body: {
      quantity,
      dimensions: { ...state.dimensions, unit: "mm" },
      config: { material: material.editorCode, printSides, finish: "none" },
    },
  }
}
