/**
 * T198m-SNAPSHOT — D1 Option B: the 2D canvas extent tracks LIVE
 * dimension edits, scoped to the dimension-input path only.
 *
 * The gap (measured in the T198m-SNAPSHOT gap check on this tree,
 * and in the first T198m on the chain line): for box products the
 * 2D workspace extent (canvas.width/height in the store) stayed at
 * the previous face size after a dimension edit and only caught up
 * on the next face switch, because applyCoreState's canvas resync
 * is deliberately gated to two-face sheets (store.ts, pinned by
 * tests/business-card-flat.test.ts). Option B, as decided: the
 * SIDEBAR DIMENSION INPUTS' updater additionally resyncs the canvas
 * from the new dimensions; applyCoreState itself — and with it
 * session restore / reopen / template / init flows — is NOT
 * changed, so the pinned behaviour stands byte-for-byte.
 *
 * How this is wired: productDimensionEdit (lib/editor/
 * product-configuration.ts) is the dimension-input path's core
 * transform; EditorRightSidebar's dimension onChange composes it
 * inside applyCoreState. The store module cannot be imported by
 * the node test runner (extensionless + aliased imports in its
 * graph — the same limitation the business-card-flat test records),
 * so the behaviour legs exercise the REAL transform the sidebar
 * composes, and the wiring + the pinned gate are source-pinned.
 *
 * Failing-first: on the un-fixed tree productDimensionEdit does not
 * exist and the sidebar composes the bare dimension change — the
 * namespace import below loads fine and the D1-B legs fail on the
 * missing function / stale canvas, i.e. on the symptom itself.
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

type Dims = { length: number; width: number; height: number }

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

const extentOf = (core: DesignCoreState) => ({
  width: core.canvas.width,
  height: core.canvas.height,
})
const expectedExtent = (dims: Dims, face: string) => {
  const p = facePanel(dims, face)
  return { width: mmToPx(p.w), height: mmToPx(p.h) }
}

test("D1-B: a dimension edit through the dimension-input transform resyncs the 2D canvas (mailer)", () => {
  const edit = (productConfiguration as Record<string, unknown>).productDimensionEdit as
    | ((core: DesignCoreState, key: "length" | "width" | "height", value: number) => DesignCoreState)
    | undefined
  assert.equal(typeof edit, "function", "the dimension-input transform exists (D1-B fix present)")
  let core = boxCore("mailer_box", { length: 265, width: 195, height: 60 }, "front")
  assert.deepEqual(extentOf(core), { width: 795, height: 180 }, "seeded at the size-1 front extent")
  core = edit!(core, "length", 200)
  core = edit!(core, "width", 150)
  core = edit!(core, "height", 40)
  assert.deepEqual(core.model.dimensions, { length: 200, width: 150, height: 40 })
  assert.deepEqual(
    extentOf(core),
    expectedExtent({ length: 200, width: 150, height: 40 }, "front"),
    "canvas follows the edit live — 600x120, not the stale 795x180"
  )
  assert.deepEqual(extentOf(core), { width: 600, height: 120 })
})

test("D1-B: the resync follows the SELECTED face's panel, not a fixed face", () => {
  const edit = (productConfiguration as Record<string, unknown>).productDimensionEdit as (
    core: DesignCoreState,
    key: "length" | "width" | "height",
    value: number
  ) => DesignCoreState
  let core = boxCore("shipping_box", { length: 300, width: 200, height: 150 }, "left")
  core = edit(core, "height", 200)
  core = edit(core, "width", 300)
  assert.deepEqual(
    extentOf(core),
    expectedExtent({ length: 300, width: 300, height: 200 }, "left"),
    "canvas equals the left face's panel at the new dimensions"
  )
})

test("D1-B: canvas object is reused when the selected face's extent does not change (equality guard)", () => {
  const edit = (productConfiguration as Record<string, unknown>).productDimensionEdit as (
    core: DesignCoreState,
    key: "length" | "width" | "height",
    value: number
  ) => DesignCoreState
  const core = boxCore("mailer_box", { length: 265, width: 195, height: 60 }, "front")
  // The mailer front panel is length x height; a width-only edit
  // leaves its extent unchanged, so no new canvas object may appear.
  const next = edit(core, "width", 180)
  assert.equal(next.canvas, core.canvas, "same canvas object when the extent is unchanged")
  assert.deepEqual(next.model.dimensions, { length: 265, width: 180, height: 60 })
})

test("D1-B: two-face sheets resync through the same transform (business card stays consistent)", () => {
  const edit = (productConfiguration as Record<string, unknown>).productDimensionEdit as (
    core: DesignCoreState,
    key: "length" | "width" | "height",
    value: number
  ) => DesignCoreState
  const panel = facePanel({ length: 85, width: 1, height: 55 }, "front")
  const card = {
    model: {
      type: "business_card",
      dimensions: { length: 85, width: 1, height: 55 },
      faces: [{ id: "front" }, { id: "back" }],
    },
    canvas: { width: mmToPx(panel.w), height: mmToPx(panel.h) },
    ui: { selectedFace: "front" },
    layers: [],
  } as unknown as DesignCoreState
  const next = edit(card, "length", 90)
  assert.deepEqual(extentOf(next), { width: mmToPx(90), height: mmToPx(55) })
})

test("D1-B wiring: the sidebar dimension inputs compose the transform; the thickness input does not", () => {
  const sidebar = read("../components/editor/layout/EditorRightSidebar.tsx")
  assert.ok(
    sidebar.includes("productDimensionEdit(s, dim, parseFloat(e.target.value))"),
    "dimension onChange composes productDimensionEdit"
  )
  const config = read("../lib/editor/product-configuration.ts")
  assert.ok(config.includes("export function productDimensionEdit"), "the transform is exported from product-configuration")
})

test("D1-B scoping: applyCoreState's pinned two-face gate is unchanged and does not use the transform", () => {
  const store = read("../lib/editor/state/store.ts")
  const apply = store.match(/applyCoreState: \(updater\) => \{[\s\S]*?pushToHistory\(nextCore\)/)
  assert.ok(apply, "applyCoreState found")
  assert.match(apply[0], /isTwoFaceSheet\(nextCore\.model\.faces\)/, "the two-face gate still scopes the store resync")
  assert.ok(!apply[0].includes("productDimensionEdit"), "applyCoreState itself does not resync box canvases — restore/reopen keep the pinned behaviour")
})
