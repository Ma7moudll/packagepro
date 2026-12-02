// Q1 — artwork assignment for the legacy (M7) dieline net.
//
// The canonical blueprint view paints each face's texture on its panel
// (DielineView, via DielineCanvas). The blueprint-absent fallback net
// (M7DielineFallback) historically painted geometry only. This module is
// the single rule that decides which net rects may carry artwork there:
//
//   A face's texture paints on a rect only where the rect's generator
//   face id AND the rect's dimensions agree with the face's printed
//   size — facePanel (SPEC §7, the canonical face sizing the texture
//   generator renders with) at the legacy generator's documented 0.5
//   display scale.
//
// Where the two mappings disagree, the correspondence is not
// established by the codebase and the artwork is withheld (and
// reported), never painted under a guessed mapping:
//   - mailer legacy layout: the l×h band panels are labelled
//     bottom/top and the l×w hanging panels front/back, so front,
//     back, top and bottom are withheld; the w×h side panels agree
//     (left/right) and paint.
//   - tuck/dust/RSC flaps and glue tabs are partial panels whose
//     dimensions never equal the full face, so they never paint.
//   - a rect whose dimensions are the transpose of the face's has no
//     established orientation in the config (the legacy config carries
//     no rotation data), so it is withheld rather than painted
//     upright-by-guess.
// The first rect that matches a face claims it; later rects with the
// same id do not repaint it. Display-only: nothing here feeds the SVG
// export, which stays geometry-only exactly as before.

import { facePanel } from "../geometry/units.ts"
import type { DielineConfig } from "./dieline-generator.ts"
import type { FaceId, ModelDimensions } from "../state/types.ts"

// The legacy generator's documented display scale (dieline-generator:
// `const scale = 0.5 // Scale factor for display`; the dieline-gen
// bridge uses the same factor). Rect dimensions are mm × this scale.
const DISPLAY_SCALE = 0.5
// Display-px tolerance for the dimension agreement check. Generator
// arithmetic at the 0.5 scale is exact for the layouts it ships; the
// tolerance only absorbs float dust, never a real size difference
// (the smallest genuine mismatch in the shipped layouts is 2px — the
// rigid lid's +4mm allowance).
const TOLERANCE_PX = 0.51

export interface NetArtworkAssignment {
  /** Index into dieline.faces -> texture data URL to paint there. */
  byIndex: Map<number, string>
  /** Face ids that have a texture but no eligible rect (withheld). */
  withheld: FaceId[]
}

export function assignNetArtwork(
  dieline: DielineConfig,
  textures: Record<string, string> | undefined,
  dimensions: ModelDimensions,
): NetArtworkAssignment {
  const byIndex = new Map<number, string>()
  if (!textures) return { byIndex, withheld: [] }

  const claimed = new Set<string>()
  dieline.faces.forEach((face, index) => {
    if (claimed.has(face.id)) return
    const texture = textures[face.id]
    if (!texture) return
    const panel = facePanel(dimensions, face.id)
    const expectedW = panel.w * DISPLAY_SCALE
    const expectedH = panel.h * DISPLAY_SCALE
    if (
      Math.abs(face.width - expectedW) <= TOLERANCE_PX &&
      Math.abs(face.height - expectedH) <= TOLERANCE_PX
    ) {
      byIndex.set(index, texture)
      claimed.add(face.id)
    }
  })

  const withheld = Object.keys(textures).filter(
    (id) => !claimed.has(id),
  ) as FaceId[]
  return { byIndex, withheld }
}
