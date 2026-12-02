/**
 * Fit-to-view for the 2D canvas (T201m) — the fit computation,
 * the auto-fit rule, and the manual-zoom record for the editor's
 * 2D view.
 *
 * Why this module exists: after D1-B (T198m) made the 2D canvas
 * extent track live dimension edits, a large new extent rendered
 * cropped at the top and bottom of the viewport — nothing fitted
 * it. The editor's only fit mechanism is the display fit inside
 * DesignCanvas2D: a CSS scale of the canvas surface, computed from
 * the viewport and the canvas extent, gated to four two-face
 * sheet types (menu_card, loyalty_card, stand_up_pouch,
 * frosted_ziplock_bag). That display scale is the editor's working
 * fit: it is the only mechanism that changes the canvas element's
 * displayed size, because the element's size is set from the
 * canvas state and Fabric's setZoom (the camera.zoom path) scales
 * only the internal viewport transform, never the element — a
 * fitted camera zoom leaves an oversized element exactly as
 * cropped as before (measured in this task's rig runs). So this
 * fix GENERALIZES the existing display fit to box canvases under
 * the auto-fit rule below, reusing its exact computation. No new
 * zoom system is introduced: the zoom controls, camera.zoom and
 * Fabric's transform are untouched by the fit.
 *
 * THE RULE (pinned by tests/canvas-fit-t201m.test.ts):
 * - The view starts in auto-fit mode. While in auto-fit, the
 *   display fit applies to every canvas: whenever the canvas
 *   extent changes (a dimension edit through the D1-B
 *   dimension-input path, a face switch) or the viewport resizes,
 *   the view refits so the WHOLE canvas is visible. The fit never
 *   upscales: an extent that already fits keeps scale 1.
 * - ANY manual zoom (the toolbar zoom buttons, the programmatic
 *   zoom hook) exits auto-fit, permanently for the session. After
 *   that, dimension edits never move the view: the display fit no
 *   longer applies and the user's camera zoom governs, exactly as
 *   before this change.
 * - The toolbar's reset-view action is the explicit fit action:
 *   it re-enters auto-fit (and resets the camera, as it always
 *   has), so the current extent is fitted again.
 * - The four sheet types are unaffected: their display fit was
 *   already always on, in auto and manual mode alike.
 * - Pan in this editor is the viewport element's own scrolling;
 *   the fit only ever sets the display scale and never touches
 *   scroll position.
 *
 * The manual-zoom record: a core commit (a dimension edit
 * included) rebuilds the store state from the history snapshot,
 * whose camera the zoom setter never updates — so on the base
 * tree a manual zoom is silently reset to the snapshot's zoom by
 * the next core commit. While in manual mode the view therefore
 * records the user's zoom here and restores it if a core commit
 * changes it (see resolveManualZoomRestore). The design store is
 * not modified; the record lives in this module, beside the fit
 * mode — it must survive DesignCanvas2D unmounting on view-mode
 * switches (PackhelpEditor swaps the canvas components), it is
 * not part of the design's history, and it is never persisted
 * with a design.
 *
 * This module is intentionally dependency-free (pure functions +
 * a tiny observable) so it can be unit-tested with the Node test
 * runner without bundling, like lib/editor/geometry/units.ts.
 */

export interface CanvasExtent {
  width: number
  height: number
}

export type CanvasFitMode = "auto" | "manual"
export type CanvasFitEvent = "manual-zoom" | "fit-action"

export const CANVAS_FIT_INITIAL_MODE: CanvasFitMode = "auto"

/**
 * The fit scale for a canvas extent inside a viewport — the
 * editor's existing sheet-fit computation, verbatim: 48px of
 * viewport margin, the canvas plus the 24px of surface padding
 * the 2D surface renders around it (the bleed padding), and
 * never above 1 (no upscale). Degenerate canvas extents
 * (non-positive) resolve to 1 — the pre-existing default scale.
 */
export function fitZoomForCanvas(canvas: CanvasExtent, viewport: CanvasExtent): number {
  const availW = Math.max(1, viewport.width - 48)
  const availH = Math.max(1, viewport.height - 48)
  if (!(canvas.width > 0) || !(canvas.height > 0)) return 1
  return Math.min(1, availW / (canvas.width + 24), availH / (canvas.height + 24))
}

/**
 * Whether the whole canvas (plus its 24px surface padding) is
 * visible inside the viewport at a given display scale — the
 * exact outcome the fit guarantees in auto mode, stated with the
 * fit's own margins.
 */
export function canvasFullyVisible(canvas: CanvasExtent, viewport: CanvasExtent, scale: number): boolean {
  const availW = Math.max(1, viewport.width - 48)
  const availH = Math.max(1, viewport.height - 48)
  return (canvas.width + 24) * scale <= availW && (canvas.height + 24) * scale <= availH
}

/**
 * The mode transition for a view event: a manual zoom always
 * lands in (and stays in) manual mode; the fit action always
 * lands in (and stays in) auto mode.
 */
export function canvasFitModeAfter(mode: CanvasFitMode, event: CanvasFitEvent): CanvasFitMode {
  return event === "manual-zoom" ? "manual" : "auto"
}

/**
 * The display scale the 2D view should apply for the current
 * extent: in auto mode, the fit scale for the extent; in manual
 * mode, exactly 1 — the fit does not scale the view at all and
 * the user's camera zoom governs, so a dimension edit in manual
 * mode does not move the view.
 */
export function resolveDisplayScale(mode: CanvasFitMode, canvas: CanvasExtent, viewport: CanvasExtent): number {
  return mode === "auto" ? fitZoomForCanvas(canvas, viewport) : 1
}

/**
 * The manual-zoom restore decision: while in manual mode, if a
 * manual zoom was recorded and the store's current zoom differs
 * from it (a core commit rebuilt the state from the history
 * snapshot and reset it), the recorded zoom is the one to
 * restore; in every other case there is nothing to restore
 * (null). In auto mode the guard is inactive — the display fit
 * governs the view there.
 */
export function resolveManualZoomRestore(
  mode: CanvasFitMode,
  recordedZoom: number | null,
  currentZoom: number
): number | null {
  if (mode !== "manual" || recordedZoom === null || recordedZoom === currentZoom) return null
  return recordedZoom
}

// --- The session's fit mode + manual-zoom record ----------------

let canvasFitMode: CanvasFitMode = CANVAS_FIT_INITIAL_MODE
let recordedManualZoom: number | null = null
const canvasFitListeners = new Set<() => void>()

export function getCanvasFitMode(): CanvasFitMode {
  return canvasFitMode
}

export function setCanvasFitMode(next: CanvasFitMode): void {
  if (next === canvasFitMode) return
  canvasFitMode = next
  canvasFitListeners.forEach((listener) => listener())
}

/** Record a view event against the current mode (see the rule). */
export function recordCanvasFitEvent(event: CanvasFitEvent): CanvasFitMode {
  const next = canvasFitModeAfter(canvasFitMode, event)
  setCanvasFitMode(next)
  return next
}

/** Record the user's manual zoom (null clears the record). */
export function recordManualZoom(zoom: number | null): void {
  recordedManualZoom = zoom
}

export function getRecordedManualZoom(): number | null {
  return recordedManualZoom
}

export function subscribeCanvasFitMode(listener: () => void): () => void {
  canvasFitListeners.add(listener)
  return () => {
    canvasFitListeners.delete(listener)
  }
}
