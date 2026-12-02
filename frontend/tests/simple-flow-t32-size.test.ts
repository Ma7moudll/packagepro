// Batch T32 addendum (b) — the flow validates its
// size like the editor does: out-of-range (or a
// cleared field) produces a visible warning in both
// languages, and nothing is silently replaced.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

import { createFlowState, validateFlowSize } from "../lib/editor/simple-flow.ts"

const component = readFileSync(new URL("../components/editor/simple/SimpleEditorFlow.tsx", import.meta.url), "utf8")
const ok = { length: 265, width: 195, height: 60 }

test("a size inside 25-1200 mm in every dimension passes", () => {
  assert.equal(validateFlowSize(ok), null)
  assert.equal(validateFlowSize({ length: 25, width: 1200, height: 25 }), null)
})

test("zero, cleared (NaN), too small and too large sizes all warn", () => {
  for (const dims of [
    { ...ok, length: 0 },
    { ...ok, width: Number.NaN }, // a cleared field
    { ...ok, height: 24 },
    { ...ok, length: 1201 },
    { ...ok, width: -5 },
  ]) {
    const warning = validateFlowSize(dims)
    assert.ok(warning, JSON.stringify(dims))
    assert.match(warning.en, /25 and 1200/)
    assert.ok(warning.ar.length > 0)
  }
})

test("the default flow state has a valid size", () => {
  const state = createFlowState({ id: "mailer_box", defaultDimensions: { length: 265, width: 195, height: 60 } })
  assert.equal(validateFlowSize(state.dimensions), null)
})

test("the component shows the warning as an alert and never coerces a cleared field to 0", () => {
  assert.match(component, /validateFlowSize\(state\.dimensions\)/)
  assert.match(component, /role="alert"/)
  assert.ok(!/parseFloat\(e\.target\.value\) \|\| 0/.test(component), "a cleared field must not become 0")
})
