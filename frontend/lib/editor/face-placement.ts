/**
 * Click-a-face placement + face-view entry for the 3D view (Q4).
 *
 * Why this module exists: in the 3D view, the editor's add flows
 * (the panels calling the store's addLayer without an explicit
 * faceId) created the new layer immediately on whichever face
 * happened to be selected, and a user pointing at the 3D box had no
 * way to say "put it THERE" — nor any action taking them from a
 * pointed face into that face's flat editor. Packhelp's editor has
 * both: a click-a-face placement mode and a per-face wall view
 * entry. This module carries the placement state, the add-flow
 * entry the panels call, and the two drivers; the 3D wiring lives
 * in DesignCanvas3D (hover, click, banner, entry chip).
 *
 * THE RULES (pinned by tests/face-placement-q4.test.ts):
 * - Interception lives at the ADD-FLOW entry (requestAdd below),
 *   which the add panels call instead of the store's addLayer —
 *   NOT inside the store. The store's addLayer is a general
 *   contract used by many non-panel consumers (duplicate/paste,
 *   template application, keyboard shortcuts, session restore,
 *   the test suite's own store legs); intercepting there changed
 *   that contract and the suite caught it. requestAdd is the
 *   panels' door; the store behind it is untouched.
 * - Interception is narrow: an add is intercepted ONLY when the
 *   current view is the 3D view AND the partial carries no explicit
 *   faceId (the caller is relying on the current-face default).
 *   Adds with an explicit faceId — duplicate/paste (full-layer
 *   spreads), patterns, QR/barcode generators, stock images, logo
 *   uploads, processed-file layers, the window.__editor* hooks —
 *   are never intercepted, and adds in the 2D / dieline / wall
 *   views are never intercepted. Add surfaces that do not call
 *   requestAdd (template application in StylesPanel, the simple
 *   flow) keep the previous behaviour entirely.
 * - An intercepted add creates NOTHING. It stashes the partial as
 *   the pending placement, together with the face that was selected
 *   when the add started (the origin face). A second intercepted
 *   add replaces the pending partial.
 * - Committing (clicking a face in the 3D view) creates the layer
 *   through the store's own actions, in the store's own order:
 *   setSelectedFace(face) — which resizes the canvas to that face
 *   through the existing action — then addLayer with the stashed
 *   partial and an explicit faceId, so the layer receives exactly
 *   the defaults the 2D add flow produces for that face (centre of
 *   that face's canvas). An explicit position authored for the
 *   origin face is kept only when the target face IS the origin
 *   face; on any other face it is dropped so the target face's
 *   centre default applies instead of another face's coordinates.
 * - After a commit the user lands in the 2D face view of the placed
 *   face, with the new layer selected (addLayer's own selection).
 *   The existing add flow lands nowhere — it stays in the current
 *   view — but a placement is a deliberate trip to a face, and the
 *   face view is where the new layer is immediately editable.
 * - Cancelling (the banner's cancel action, Esc, or leaving the 3D
 *   view) creates nothing. Committing to a face the model does not
 *   carry keeps the pending placement and creates nothing.
 * - Q7 EXCEPTION (reviewer decision, T219m): the Add panel's
 *   three text buttons (Heading / Subheading / Body text) do NOT
 *   arm a placement in the 3D view. They call requestAddImmediate
 *   below, which delegates straight to the store's addLayer — the
 *   same delegation requestAdd performs whenever its rule does
 *   not apply — so the text lands at once on the currently
 *   selected face, with exactly the defaults the 2D add flow
 *   produces for that face, and no banner appears. A face is
 *   always selected, so the immediate path always has a target;
 *   choosing a DIFFERENT face is one plain face click (which
 *   selects it) before the text click, or Q4's armed flow for the
 *   kinds that still arm. The exception is scoped to those three
 *   buttons' entry: requestAdd's contract is unchanged, so text
 *   templates and every other add kind (shapes, elements,
 *   uploads, brand kit) still arm in 3D exactly as before.
 * - Face validity mirrors the 3D canvas's own rule
 *   (DesignCanvas3D's useFaceValidity): a face is offered when it
 *   is listed in model.faces, or when its outer sibling is (an
 *   inside_* id maps to the outer face). Meshes the model cannot
 *   identify (no userData.faceId — decorative meshes, cut edges)
 *   never resolve to a face and are never offered.
 * - The face-view entry (enterFaceView) is the same validity rule
 *   plus the editor's existing face state: setSelectedFace(face)
 *   then setViewMode("2d") — the 2D view IS the per-face flat
 *   editor (DesignCanvas2D driven by ui.selectedFace). The "wall"
 *   view mode is a tiling pattern preview, not a face editor, so
 *   the entry never targets it.
 *
 * The pending state lives in this module (the canvas-fit.ts
 * pattern: a tiny observable beside the computation), NOT in the
 * design store: it is ephemeral interaction state, it must survive
 * DesignCanvas3D unmounting on view-mode switches, it is not part
 * of the design's history, and it is never persisted with a design.
 * This module is intentionally free of store imports so it can be
 * unit-tested with the Node test runner without bundling; the
 * drivers take a structural store handle.
 */

import type { FaceId, Layer } from "./state/types"

export interface PendingPlacement {
  partial: Partial<Layer>
  originFaceId: FaceId
}

/** Structural minimum of the design store the drivers need. */
export interface PlacementStoreHandle {
  getState(): {
    ui: { selectedFace: FaceId; viewMode: string }
    model: { faces: readonly { id: string }[] }
    setSelectedFace: (faceId: FaceId) => void
    setViewMode: (mode: "2d" | "3d" | "dieline" | "wall") => void
    addLayer: (partial: Partial<Layer>) => string
  }
}

let pending: PendingPlacement | null = null
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((l) => l())
}

export function getPendingPlacement(): PendingPlacement | null {
  return pending
}

export function subscribePlacement(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * The interception predicate: an add routes through placement only
 * in the 3D view and only when the caller did not name a face.
 */
export function shouldInterceptPlacement(
  partial: Partial<Layer>,
  viewMode: string,
): boolean {
  return viewMode === "3d" && !partial.faceId
}

/** Stash an intercepted add as the pending placement (replacing any). */
export function beginPlacement(
  partial: Partial<Layer>,
  originFaceId: FaceId,
): void {
  pending = { partial, originFaceId }
  emit()
}

/**
 * The add-flow entry the panels call. When the placement rule
 * applies (3D view, no explicit faceId) the add is stashed as the
 * pending placement and the empty string tells the caller no layer
 * exists yet; in every other case it delegates to the store's
 * addLayer unchanged and returns the new layer's id.
 */
export function requestAdd(
  store: PlacementStoreHandle,
  partial: Partial<Layer>,
): string {
  const state = store.getState()
  if (shouldInterceptPlacement(partial, state.ui.viewMode)) {
    beginPlacement(partial, state.ui.selectedFace)
    return ""
  }
  return state.addLayer(partial)
}

/**
 * The immediate add-flow entry (Q7): the Add panel's text buttons
 * call this instead of requestAdd. It never intercepts — in every
 * view it delegates to the store's addLayer unchanged and returns
 * the new layer's id, so in the 3D view the element is created at
 * once on the currently selected face (addLayer's own face and
 * centre defaults), exactly as the same add behaves in the 2D
 * view through requestAdd's non-intercepted path.
 */
export function requestAddImmediate(
  store: PlacementStoreHandle,
  partial: Partial<Layer>,
): string {
  return store.getState().addLayer(partial)
}

/** Cancel the pending placement. Nothing is created. */
export function cancelPlacement(): void {
  if (pending === null) return
  pending = null
  emit()
}

/**
 * The 3D canvas's own face-validity rule: the face is listed in the
 * model's face list, or its outer sibling is (inside_* → outer).
 */
export function faceIsOffered(
  faceId: string,
  faces: readonly { id: string }[],
): boolean {
  if (faces.some((f) => f.id === faceId)) return true
  return faces.some((f) => f.id === faceId.replace("inside_", ""))
}

/**
 * Wall-view entry: switch to the pointed face's flat editor (the
 * 2D face view) through the store's existing face + view actions.
 * Returns false — changing nothing — for a face the model does
 * not carry.
 */
export function enterFaceView(
  store: PlacementStoreHandle,
  faceId: FaceId,
): boolean {
  const state = store.getState()
  if (!faceIsOffered(faceId, state.model.faces)) return false
  state.setSelectedFace(faceId)
  state.setViewMode("2d")
  return true
}

/**
 * Commit the pending placement onto the clicked face. Returns the
 * new layer's id, or null when there is nothing to place or the
 * face is not offered (in which case the pending placement is
 * kept and nothing is created).
 */
export function placePendingOnFace(
  store: PlacementStoreHandle,
  faceId: FaceId,
): string | null {
  if (pending === null) return null
  const state = store.getState()
  if (!faceIsOffered(faceId, state.model.faces)) return null
  const { partial, originFaceId } = pending
  pending = null
  emit()
  const placed: Partial<Layer> = { ...partial, faceId }
  if (faceId !== originFaceId) {
    // The stashed position was authored in the origin face's canvas
    // coordinates; on any other face the target face's own centre
    // default (computed by addLayer after the face switch) applies.
    delete placed.position
  }
  state.setSelectedFace(faceId)
  const id = state.addLayer(placed)
  state.setViewMode("2d")
  return id
}
