import { nanoid } from "nanoid"
import type { DesignCoreState, FaceId, Layer } from "./state/types"

/**
 * T218m — whole-box pattern application (an addition, not a
 * replacement; reviewer decision on T215m study question Q6).
 *
 * The Patterns panel's tile click has always placed the chosen
 * pattern as ONE image layer on the currently selected face, with
 * the panel's fixed settings. This module is the second, explicit
 * action: the SAME layer, instantiated once per face, committed
 * by the caller through applyCoreState so the whole application
 * is a single history step (one undo).
 *
 * THE FACE SET is the model's own enumeration — `core.model.faces`,
 * in model order. Nothing here invents a face list:
 * - initFromEditorConfig builds that list from the product's
 *   print sides (the six outside faces, plus the six inside faces
 *   when the variant prints two sides), filtered by the backend
 *   structure when one is supplied. A one-sided mailer therefore
 *   receives the pattern on exactly front / back / left / right /
 *   top / bottom.
 * - The store's un-initialised default core enumerates all twelve
 *   faces, and whole-box follows the model there too.
 *
 * THE LAYER SHAPE mirrors the store's addLayer construction field
 * for field (same defaults for anything the template omits), so a
 * whole-box layer is indistinguishable from a single-face layer
 * except for its id and faceId. Two deliberate differences from
 * addLayer: the template's own id is never reused (each face needs
 * a distinct layer id), and the selection afterwards is the layer
 * created for the currently selected face — the same "the new
 * layer is selected" outcome addLayer produces — falling back to
 * the first created layer if the selected face is not in the
 * model's list.
 *
 * RE-APPLY SEMANTICS follow the existing single-face path: a tile
 * re-click appends a duplicate layer rather than skipping or
 * replacing, so a whole-box re-apply appends a second layer per
 * face. Nothing is skipped and nothing is removed.
 *
 * PLACEMENT-LEVEL WITHHOLDINGS: there are none to override. The
 * single-face path places on any face the user can select (no
 * creation-time guard exists in the panel or addLayer), and this
 * transform creates layers through the same store data, so it can
 * neither bypass nor introduce a withholding. The output-level
 * boundaries that do exist (print-coverage flagging of inside-face
 * artwork on two-face sheets, the M7 fallback net's display
 * mapping) operate on layers after creation, identically for
 * layers created either way.
 */

/** The faces a whole-box application covers, in model order. */
export function wholeBoxFaceIds(core: DesignCoreState): FaceId[] {
  return core.model.faces.map((face) => face.id)
}

/**
 * Append one copy of the template layer per model face. A model
 * with no faces returns the SAME core object (no history step) —
 * the same no-op honesty as the other core transforms.
 */
export function applyPatternToWholeBox(
  core: DesignCoreState,
  template: Partial<Layer>,
): DesignCoreState {
  const faceIds = wholeBoxFaceIds(core)
  if (faceIds.length === 0) return core

  const position = template.position ?? {
    x: core.canvas.width / 2,
    y: core.canvas.height / 2,
  }

  const created: Layer[] = faceIds.map((faceId) => ({
    id: nanoid(),
    type: template.type ?? "text",
    name: template.name ?? "Layer",
    visible: template.visible ?? true,
    locked: template.locked ?? false,
    opacity: template.opacity ?? 1,
    blendMode: template.blendMode ?? "normal",
    position,
    rotation: template.rotation ?? 0,
    scale: template.scale ?? { x: 1, y: 1 },
    faceId,
    textProperties: template.textProperties,
    imageProperties: template.imageProperties,
    shapeProperties: template.shapeProperties,
  }))

  const selected =
    created.find((layer) => layer.faceId === core.ui.selectedFace) ?? created[0]

  return {
    ...core,
    layers: [...core.layers, ...created],
    selectedLayerIds: [selected.id],
  }
}
