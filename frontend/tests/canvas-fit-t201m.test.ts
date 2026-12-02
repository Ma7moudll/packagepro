/**
 * T201m — fit-to-view for the 2D canvas after dimension edits.
 *
 * The defect (from the T198m D1-B evidence): D1-B's resync gives
 * the 2D canvas the correct new extent after a dimension edit, but
 * nothing fits that extent into the viewport — at large sizes the
 * enlarged canvas renders cropped at the top and bottom.
 *
 * The mechanism: the editor's only fit is the DISPLAY fit inside
 * DesignCanvas2D — a CSS scale of the canvas surface computed
 * from the viewport and the canvas extent — gated to four
 * two-face sheet types. It is the only mechanism that changes the
 * canvas element's displayed size: the element's size is set from
 * the canvas state, and Fabric's setZoom (the camera.zoom path)
 * scales only the internal viewport transform, never the element
 * (a fitted camera zoom leaves an oversized element exactly as
 * cropped — measured in this task's first rig run, which is why
 * the fit generalizes the display scale instead of driving
 * camera.zoom). This fix generalizes that existing display fit to
 * box canvases under the auto-fit rule; no new zoom system.
 *
 * THE RULE (stated in lib/editor/canvas-fit.ts and pinned here):
 * the view starts in auto-fit; while in auto-fit, a canvas extent
 * change (dimension edit through the D1-B path, face switch) or a
 * viewport resize refits so the whole canvas is visible; ANY
 * manual zoom (toolbar buttons, the zoom hook) exits auto-fit
 * permanently for the session, after which dimension edits never
 * move the view; the toolbar's reset-view action is the explicit
 * fit action and re-enters auto-fit. The sheet types' display fit
 * was already always on and is unchanged. Pan in this editor is
 * the viewport's own scrolling, which the fit never touches.
 * A manual zoom is also RECORDED: a core commit rebuilds the
 * store state from the history snapshot, whose camera the zoom
 * setter never updates, so on the base tree the next dimension
 * edit silently resets a manual zoom — in manual mode the view
 * restores the recorded zoom (resolveManualZoomRestore legs).
 *
 * Leg kinds, labelled honestly:
 * - BEHAVIOUR legs exercise the real dimension-input transform
 *   (productDimensionEdit — the exact transform the sidebar
 *   composes) and the real fit decision functions the component
 *   calls, asserting exact display-scale values and exact
 *   visibility outcomes for the resulting extents.
 * - SOURCE-PIN legs pin the component wiring (the generalized
 *   display-fit effect and JSX gate, the manual-zoom exit and
 *   record, the fit action, the restore guard) and the scoping
 *   (the design store and applyCoreState are untouched).
 * The in-browser visibility outcome (canvas element fully inside
 * the viewport element, no cropped edges) is proven by the rig
 * runs recorded with this task, not by these unit legs.
 *
 * Failing-first: on the un-fixed tree lib/editor/canvas-fit.ts
 * does not exist — the dynamic import below resolves to {} and
 * every fit leg fails on the missing functions, i.e. on the
 * symptom itself (no fit exists to apply).
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import * as productConfiguration from "../lib/editor/product-configuration.ts"
import { facePanel, mmToPx } from "../lib/editor/geometry/units.ts"
import type { DesignCoreState } from "../lib/editor/state/types.ts"

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8")

const canvasFit = (await import("../lib/editor/canvas-fit.ts").catch(() => ({}))) as Record<string, unknown>

type Dims = { length: number; width: number; height: number }
type Extent = { width: number; height: number }

const fitZoomForCanvas = canvasFit.fitZoomForCanvas as
  | ((canvas: Extent, viewport: Extent) => number)
  | undefined
const resolveDisplayScale = canvasFit.resolveDisplayScale as
  | ((mode: string, canvas: Extent, viewport: Extent) => number)
  | undefined
const canvasFullyVisible = canvasFit.canvasFullyVisible as
  | ((canvas: Extent, viewport: Extent, scale: number) => boolean)
  | undefined
const canvasFitModeAfter = canvasFit.canvasFitModeAfter as
  | ((mode: string, event: string) => string)
  | undefined
const resolveManualZoomRestore = canvasFit.resolveManualZoomRestore as
  | ((mode: string, recordedZoom: number | null, currentZoom: number) => number | null)
  | undefined

// A representative small editor viewport. The fit computation's
// own margins: 48px of viewport margin, 24px of surface padding
// (the bleed padding the 2D surface renders around the canvas) —
// the same constants the editor's sheet fit uses.
const VP = { width: 700, height: 520 }
const AVAIL = { width: VP.width - 48, height: VP.height - 48 } // 652 x 472

function boxCore(type: string, dims: Dims, selectedFace: string): DesignCoreState {
  const panel = facePanel(dims, selectedFace)
  return {
    model: {
      type,
      dimensions: { ...dims },
      faces: ["front", "back", "left", "right", "top", "bottom"].map((id) => ({ id })),
    },
    canvas: { width: mmToPx(panel.w), height: mmToPx(panel.h) },
    ui: { selectedFace },
    layers: [],
  } as unknown as DesignCoreState
}

const edit = (productConfiguration as Record<string, unknown>).productDimensionEdit as (
  core: DesignCoreState,
  key: "length" | "width" | "height",
  value: number
) => DesignCoreState

function editTo(type: string, from: Dims, to: Dims): Extent {
  let core = boxCore(type, from, "front")
  core = edit(core, "length", to.length)
  core = edit(core, "width", to.width)
  core = edit(core, "height", to.height)
  return { width: core.canvas.width, height: core.canvas.height }
}

test("fit module: the fit decision functions exist (fix present)", () => {
  assert.equal(typeof fitZoomForCanvas, "function", "fitZoomForCanvas exported")
  assert.equal(typeof resolveDisplayScale, "function", "resolveDisplayScale exported")
  assert.equal(typeof canvasFullyVisible, "function", "canvasFullyVisible exported")
  assert.equal(typeof canvasFitModeAfter, "function", "canvasFitModeAfter exported")
  assert.equal(typeof resolveManualZoomRestore, "function", "resolveManualZoomRestore exported")
  assert.equal(canvasFit.CANVAS_FIT_INITIAL_MODE, "auto", "the view starts in auto-fit mode")
})

test("fit computation: exact fit scale for the three large sizes (hand-computed)", () => {
  // folding_carton 200x120x250 -> front panel 200x250mm -> 600x750 px canvas.
  assert.equal(fitZoomForCanvas!({ width: 600, height: 750 }, VP), 472 / 774)
  // shipping_box 400x300x200 -> front panel 400x200mm -> 1200x600 px canvas.
  assert.equal(fitZoomForCanvas!({ width: 1200, height: 600 }, VP), 652 / 1224)
  // rigid_box 260x190x100 -> front panel 260x100mm -> 780x300 px canvas.
  assert.equal(fitZoomForCanvas!({ width: 780, height: 300 }, VP), 652 / 804)
})

test("fit computation: at scale 1 the large extents are NOT fully visible (the symptom, in transform terms)", () => {
  assert.equal(canvasFullyVisible!({ width: 600, height: 750 }, VP, 1), false, "folding_carton extent overflows at scale 1")
  assert.equal(canvasFullyVisible!({ width: 1200, height: 600 }, VP, 1), false, "shipping_box extent overflows at scale 1")
  assert.equal(canvasFullyVisible!({ width: 780, height: 300 }, VP, 1), false, "rigid_box extent overflows at scale 1")
})

test("(a) dimension edit in auto-fit mode: the resolved display scale makes the whole canvas visible — folding_carton", () => {
  const extent = editTo("folding_carton", { length: 150, width: 100, height: 200 }, { length: 200, width: 120, height: 250 })
  assert.deepEqual(extent, { width: 600, height: 750 }, "D1-B resync produced the size-2 front extent")
  const scale = resolveDisplayScale!("auto", extent, VP)
  assert.equal(scale, 472 / 774, "the view refits to the exact fit scale for the new extent")
  assert.ok(scale < 1, "the fit actually shrank the view (the canvas did not fit at scale 1)")
  assert.equal(canvasFullyVisible!(extent, VP, scale), true, "the whole canvas is visible at the fitted scale")
  assert.ok((extent.height + 24) * scale <= AVAIL.height, "fitted height fits the available viewport height exactly")
})

test("(a) dimension edit in auto-fit mode: shipping_box and rigid_box large sizes", () => {
  const ship = editTo("shipping_box", { length: 300, width: 200, height: 150 }, { length: 400, width: 300, height: 200 })
  assert.deepEqual(ship, { width: 1200, height: 600 })
  assert.equal(resolveDisplayScale!("auto", ship, VP), 652 / 1224)
  assert.equal(canvasFullyVisible!(ship, VP, resolveDisplayScale!("auto", ship, VP)), true)

  const rigid = editTo("rigid_box", { length: 200, width: 150, height: 80 }, { length: 260, width: 190, height: 100 })
  assert.deepEqual(rigid, { width: 780, height: 300 })
  assert.equal(resolveDisplayScale!("auto", rigid, VP), 652 / 804)
  assert.equal(canvasFullyVisible!(rigid, VP, resolveDisplayScale!("auto", rigid, VP)), true)
})

test("(a) keystroke burst: every intermediate extent stays visible and the final scale has no drift", () => {
  // Typing "200" into the length field fires one edit per keystroke
  // (2, 20, 200); then width 120 and height 250 the same way. In
  // auto-fit mode each edit resolves the fit for the CURRENT extent
  // only — a pure function of the extent — so the burst lands
  // exactly on the single-shot fit for the final extent.
  let core = boxCore("folding_carton", { length: 150, width: 100, height: 200 }, "front")
  let scale = 1
  const steps: Array<["length" | "width" | "height", number]> = [
    ["length", 2], ["length", 20], ["length", 200],
    ["width", 12], ["width", 120],
    ["height", 25], ["height", 250],
  ]
  for (const [key, value] of steps) {
    core = edit(core, key, value)
    const extent = { width: core.canvas.width, height: core.canvas.height }
    scale = resolveDisplayScale!("auto", extent, VP)
    assert.equal(
      canvasFullyVisible!(extent, VP, scale),
      true,
      `after the ${key}=${value} keystroke the current extent ${extent.width}x${extent.height} is fully visible at scale ${scale}`
    )
  }
  assert.deepEqual(
    { width: core.canvas.width, height: core.canvas.height },
    { width: 600, height: 750 },
    "the burst ends at the size-2 extent"
  )
  assert.equal(scale, 472 / 774, "the final scale equals the single-shot fit for the final extent — no accumulated drift")
  assert.equal(scale, fitZoomForCanvas!({ width: 600, height: 750 }, VP))
})

test("(b) manual zoom exits auto-fit: the fit no longer scales the view after a dimension edit", () => {
  assert.equal(canvasFitModeAfter!("auto", "manual-zoom"), "manual")
  assert.equal(canvasFitModeAfter!("manual", "manual-zoom"), "manual", "manual mode is sticky")
  const extent = editTo("folding_carton", { length: 150, width: 100, height: 200 }, { length: 200, width: 120, height: 250 })
  assert.equal(
    resolveDisplayScale!("manual", extent, VP),
    1,
    "in manual mode the display scale is exactly 1 — the fit does not scale the view and the user's camera zoom governs"
  )
})

test("(b) manual zoom record: a core commit that resets the zoom is restored; every other case is left alone", () => {
  // The base-tree behaviour this guards: a core commit rebuilds
  // the store state from the history snapshot (whose camera the
  // zoom setter never updates), resetting a manual zoom of 1.2
  // back to the snapshot's 1 on the next dimension edit.
  assert.equal(
    resolveManualZoomRestore!("manual", 1.2, 1),
    1.2,
    "manual mode + recorded 1.2 + current reset to 1 -> restore the user's exact 1.2"
  )
  assert.equal(
    resolveManualZoomRestore!("manual", 1.2, 1.2),
    null,
    "the current zoom already is the recorded zoom -> nothing to restore"
  )
  assert.equal(
    resolveManualZoomRestore!("auto", 1.2, 1),
    null,
    "auto mode -> the guard is inactive (the display fit governs the view)"
  )
  assert.equal(
    resolveManualZoomRestore!("manual", null, 1),
    null,
    "no manual zoom recorded yet -> nothing to restore"
  )
})

test("fit action: the reset-view action re-enters auto-fit and fits the current extent", () => {
  assert.equal(canvasFitModeAfter!("manual", "fit-action"), "auto")
  assert.equal(canvasFitModeAfter!("auto", "fit-action"), "auto")
  const extent = { width: 600, height: 750 }
  assert.equal(
    resolveDisplayScale!(canvasFitModeAfter!("manual", "fit-action"), extent, VP),
    472 / 774,
    "after re-entering auto-fit the current extent is fitted again"
  )
})

test("small-size control: an extent that already fits at scale 1 resolves to exactly 1 (nothing moves)", () => {
  const extent = editTo("mailer_box", { length: 265, width: 195, height: 60 }, { length: 200, width: 150, height: 40 })
  assert.deepEqual(extent, { width: 600, height: 120 })
  const bigViewport = { width: 1400, height: 900 }
  assert.equal(canvasFullyVisible!(extent, bigViewport, 1), true, "control premise: this extent fits at scale 1 in this viewport")
  assert.equal(
    resolveDisplayScale!("auto", extent, bigViewport),
    1,
    "auto-fit never upscales and never moves a view that already fits"
  )
  assert.equal(fitZoomForCanvas!(extent, bigViewport), 1)
})

test("wiring (source pin): DesignCanvas2D generalizes the display fit under the auto-fit rule", () => {
  const canvas = read("../components/editor/canvas/DesignCanvas2D.tsx")
  assert.ok(canvas.includes("canvas-fit"), "the 2D canvas imports the fit module")
  assert.ok(canvas.includes("resolveDisplayScale("), "the display-fit effect resolves the scale through the fit decision")
  assert.ok(canvas.includes("displayFit"), "the surface sizing/transform is gated on the generalized displayFit condition")
  assert.match(
    canvas,
    /const displayFit = fitSheet \|\| fitMode === "auto"/,
    "displayFit is the sheet condition OR auto-fit mode — box canvases are fitted only in auto mode"
  )
  assert.ok(canvas.includes("data-sheet-surface"), "the sheet surface the fit scales is still the rendered surface")
})

test("wiring (source pin): manual zoom exits and is recorded, the reset-view action re-enters, the restore guard is wired", () => {
  const canvas = read("../components/editor/canvas/DesignCanvas2D.tsx")
  assert.ok(canvas.includes('"manual-zoom"') || canvas.includes("'manual-zoom'"), "a manual-zoom event is recorded by the zoom controls")
  assert.ok(canvas.includes('"fit-action"') || canvas.includes("'fit-action'"), "a fit-action event is recorded by the reset-view control")
  assert.ok(canvas.includes("recordManualZoom("), "manual zooms are recorded for the restore guard")
  assert.ok(canvas.includes("resolveManualZoomRestore("), "the restore guard effect resolves through the fit decision")
})

test("scoping (source pin): the design store, applyCoreState and the dimension transform are untouched by the fit", () => {
  const store = read("../lib/editor/state/store.ts")
  assert.ok(!store.includes("canvas-fit"), "the design store does not import the fit module — fit mode lives outside the design state and its history")
  const apply = store.match(/applyCoreState: \(updater\) => \{[\s\S]*?pushToHistory\(nextCore\)/)
  assert.ok(apply, "applyCoreState found")
  assert.match(apply[0], /isTwoFaceSheet\(nextCore\.model\.faces\)/, "the pinned two-face gate is unchanged")
  const config = read("../lib/editor/product-configuration.ts")
  assert.ok(!config.includes("canvas-fit"), "productDimensionEdit is unchanged — the fit is a view-layer concern only")
})
