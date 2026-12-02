// Batch T194m — the guarded product switch for the
// simple editor flow, behind NEXT_PUBLIC_CHANGE_PRODUCT
// (default off; see change-product-flags.ts).
//
// Why this exists: the flow's original product-change
// path (selectProduct in simple-flow.ts) resets the
// dimensions and the quantity, but carries the material
// code, the print side and the artwork note across
// silently — including when the new product does not
// offer that material (FLOW_MATERIALS editorCode not in
// the product's availableMaterials) or does not support
// that print side (supportsPrintCoverage). Nothing told
// the user anything was kept or lost.
//
// This module is the ONE place a chooser-driven switch
// is decided. It is a pure function over the flow state
// and the target product record, so it is unit-testable
// without rendering. The rule, per category:
//
// - dimensions: the flow's dimensions are generic
//   length × width × height in mm for every product,
//   validated by the one product-independent range in
//   validateFlowSize (25–1200 mm; products-data defines
//   no per-product limits). Dimensions that pass that
//   validation CARRY. Dimensions that fail it (including
//   a cleared field stored as NaN) RESET to the new
//   product's catalogue defaultDimensions.
// - material: carries only when the current flow
//   material's editorCode is in the new product's
//   availableMaterials. Otherwise it RESETS to the
//   first FLOW_MATERIALS entry the new product offers;
//   if the product offers none of the flow materials,
//   it falls back to the flow's first material (the
//   createFlowState default) and the reset is still
//   reported.
// - artwork: the flow's artwork state is the free-text
//   artwork note plus the print side. A non-empty note
//   was written for the old product's artwork step, so
//   it is CLEARED on any product change. The print side
//   carries only when the new product's
//   supportsPrintCoverage includes it; otherwise it
//   RESETS to "outside" when supported, else the
//   product's first supported side. Either change is
//   reported under the single "artwork" category.
// - quantity and template: unchanged from the flow's
//   existing product-change behaviour — quantity is
//   reset to the new product's MOQ (selectProduct and
//   createFlowState both do this) and any applied
//   template is cleared. Neither is a notice category.
//
// Wherever compatibility cannot be determined from the
// code, the category RESETS — fail-safe. The function
// returns the list of categories actually reset, in the
// fixed order dimensions, material, artwork, so the
// component can show a notice naming exactly what was
// reset — and show nothing when the list is empty.
// Choosing the current product again is a no-op: the
// input state is returned untouched and the list is
// empty.

import {
  FLOW_MATERIALS,
  createFlowState,
  validateFlowSize,
  type FlowState,
} from "./simple-flow.ts"
import type { ModelDimensions } from "./state/types"

export type ProductSwitchReset = "dimensions" | "material" | "artwork"

export interface ProductSwitchTarget {
  id: string
  defaultDimensions: ModelDimensions
  availableMaterials: string[]
  supportsPrintCoverage: readonly string[]
}

export interface ProductSwitchResult {
  state: FlowState
  resets: ProductSwitchReset[]
}

export function switchFlowProduct(state: FlowState, next: ProductSwitchTarget): ProductSwitchResult {
  if (next.id === state.productId) return { state, resets: [] }

  const resets: ProductSwitchReset[] = []
  const base = createFlowState(next)

  // Dimensions: carry only when the current values pass
  // the flow's one product-independent size validation.
  let dimensions = base.dimensions
  if (validateFlowSize(state.dimensions) === null) {
    dimensions = { ...state.dimensions }
  } else {
    resets.push("dimensions")
  }

  // Material: carry only when the new product offers
  // the current material's editor code.
  const currentMaterial = FLOW_MATERIALS.find((m) => m.code === state.materialCode)
  let materialCode = base.materialCode
  if (currentMaterial && next.availableMaterials.includes(currentMaterial.editorCode)) {
    materialCode = state.materialCode
  } else {
    const offered = FLOW_MATERIALS.find((m) => next.availableMaterials.includes(m.editorCode))
    materialCode = offered ? offered.code : FLOW_MATERIALS[0].code
    resets.push("material")
  }

  // Artwork: a non-empty note is cleared; the print
  // side carries only when the new product supports it.
  let artworkReset = false
  if (state.artworkNote.trim() !== "") artworkReset = true
  let printSide = base.printSide
  if (next.supportsPrintCoverage.includes(state.printSide)) {
    printSide = state.printSide
  } else {
    printSide = next.supportsPrintCoverage.includes("outside")
      ? "outside"
      : ((next.supportsPrintCoverage[0] as FlowState["printSide"]) ?? "outside")
    artworkReset = true
  }
  if (artworkReset) resets.push("artwork")

  return {
    state: {
      ...base,
      dimensions,
      materialCode,
      printSide,
      artworkNote: "",
    },
    resets,
  }
}
