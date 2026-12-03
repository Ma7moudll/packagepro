// Batch T211m — roadmap step 2 (T205m §5.3.2 / G1): the
// structured capture builders. When a configuration hits
// QUOTE_REQUIRED, the request the customer sends must carry the
// configuration AS DESIGNED — product, dimensions, material and
// option selections, quantity, and the design/session references
// — so nobody re-types it and nothing is silently substituted.
// These builders are framework-free and pure: they read the
// editor core state (or the simple flow's state) and produce
// the POST /quotes/requests body. They never invent a field:
// a value the state does not carry is omitted, and no price of
// any kind is ever part of the snapshot (the backend refuses
// price-shaped keys by name, and a leg here pins the same rule
// on this side).

import type { CreateQuoteRequestBody } from "../api/quotes.ts"
import type { DesignCoreState } from "./state/types.ts"
import { FLOW_MATERIALS, type FlowState } from "./simple-flow.ts"
import { resolveFlowProduct } from "./simple-flow-quote.ts"

export function buildEditorQuoteRequestBody(
  core: DesignCoreState,
  quantity: number,
): CreateQuoteRequestBody {
  const { model, product, productConfig } = core
  const options: Record<string, string> = {}
  if (productConfig) {
    for (const [key, value] of Object.entries(productConfig)) {
      if (typeof value === "string" && value.length > 0) options[key] = value
    }
  }
  const configuration: Record<string, unknown> = {
    source: "editor",
    product: product
      ? { id: product.id, slug: product.slug, type: product.type }
      : { type: model.type },
    modelType: model.type,
    dimensions: {
      length: model.dimensions.length,
      width: model.dimensions.width,
      height: model.dimensions.height,
      unit: "mm",
    },
    material: model.material,
    specification: {
      printCoverage: model.printCoverage,
      finishing: model.finishing,
      lamination: model.lamination,
      adhesiveStrip: model.adhesiveStrip,
      ...(model.fluteType ? { fluteType: model.fluteType } : {}),
      ...(model.thickness !== undefined ? { thickness: model.thickness } : {}),
      ...(model.carrierHandle ? { carrierHandle: model.carrierHandle } : {}),
      customMaterialRequested: model.materialSpecification != null,
      customBoardRequested: model.boardSpecification != null,
      raisedPrintRequested: core.layers.some((layer) => layer.raisedPrint != null),
    },
    options,
  }
  return {
    productId: product?.id ?? null,
    productSlug: product?.slug ?? null,
    designId: core.designId ?? null,
    sessionId: core.sessionId ?? null,
    quantity,
    configuration,
  }
}

export function buildFlowQuoteRequestBody(state: FlowState): CreateQuoteRequestBody | null {
  const resolved = resolveFlowProduct(state.productId)
  if (!resolved) return null
  const material = FLOW_MATERIALS.find((entry) => entry.code === state.materialCode)
  const configuration: Record<string, unknown> = {
    source: "simple-flow",
    product: { slug: resolved.slug, type: resolved.productType },
    dimensions: {
      length: state.dimensions.length,
      width: state.dimensions.width,
      height: state.dimensions.height,
      unit: "mm",
    },
    material: material
      ? { code: material.code, editorCode: material.editorCode }
      : { code: state.materialCode },
    specification: { printSide: state.printSide },
    ...(state.templateId ? { templateId: state.templateId } : {}),
    ...(state.artworkNote ? { artworkNote: state.artworkNote } : {}),
  }
  return {
    productId: resolved.productId,
    productSlug: resolved.slug,
    quantity: state.quantity,
    configuration,
  }
}
