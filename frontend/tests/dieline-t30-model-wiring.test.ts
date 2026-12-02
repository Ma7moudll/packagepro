// Batch T30 — the model wiring of the thickness
// prototype (step 25). The store and the components
// cannot be imported under node strip-types, so the
// wiring is pinned at source level; the behaviour it
// feeds (dispatcher, bridge, spec) is pinned for real
// in dieline-t30-thickness.test.ts.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8")

test("ModelState carries an optional entered thickness", () => {
  const types = read("../lib/editor/state/types.ts")
  assert.match(types, /thickness\?: number/)
})

test("M7 passes model.thickness to generateDieline and depends on it", () => {
  const m7 = read("../components/editor/canvas/M7DielineFallback.tsx")
  assert.match(m7, /generateDieline\(model\.type, model\.dimensions, model\.thickness\)/)
  assert.match(m7, /\[model\.type, model\.dimensions, model\.thickness\]/)
})

test("the sidebar offers the thickness input only behind the flag", () => {
  const bar = read("../components/editor/layout/EditorRightSidebar.tsx")
  assert.match(bar, /dielineThicknessEnabled\(\)/)
  assert.match(bar, /thickness: e\.target\.value === "" \? undefined : parseFloat\(e\.target\.value\)/)
})

test("a product/preset switch resets the entered thickness", () => {
  const store = read("../lib/editor/state/store.ts")
  assert.match(store, /thickness: undefined,/)
})
