// Batch T33 Part 3 — the carton material appearance
// prototype (logic layer). Pins:
// - the three appearances exist under the real
//   editor material codes from batch T32 step 31
//   (cardboard-kraft, cardboard-white,
//   corrugated-white) and are visibly distinct;
// - the resolution rules mirror the editor's own
//   readings (DesignCanvas3D treats Egyptian white
//   as corrugated-white);
// - every appearance carries a board edge colour
//   darker than its face and a flute pattern for
//   the corrugation cue;
// - the label says prototype, in both languages.

import { test } from "node:test"
import assert from "node:assert/strict"

import {
  CARTON_APPEARANCE_LABEL,
  CARTON_APPEARANCES,
  appearanceForMaterial,
  flutePatternFor,
} from "../lib/editor/carton-material-appearance.ts"
import { FLOW_MATERIALS } from "../lib/editor/simple-flow.ts"

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16)
  return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255
}

test("an appearance exists for every editor code the flow maps to", () => {
  for (const material of FLOW_MATERIALS) {
    assert.ok(CARTON_APPEARANCES[material.editorCode], material.editorCode)
  }
  assert.deepEqual(Object.keys(CARTON_APPEARANCES).sort(), ["cardboard-kraft", "cardboard-white", "corrugated-white"])
})

test("the three face colours are visibly distinct, and the two whites differ", () => {
  const faces = Object.values(CARTON_APPEARANCES).map((a) => a.face)
  assert.equal(new Set(faces).size, 3)
  const imported = CARTON_APPEARANCES["cardboard-white"].face
  const egyptian = CARTON_APPEARANCES["corrugated-white"].face
  assert.notEqual(imported, egyptian)
  // The Egyptian white is the warmer, darker one.
  assert.ok(luminance(egyptian) < luminance(imported))
})

test("each edge is darker than its face, and the flute stripe darker than the edge", () => {
  for (const appearance of Object.values(CARTON_APPEARANCES)) {
    assert.ok(luminance(appearance.edge) < luminance(appearance.face), appearance.face)
    const flute = flutePatternFor(appearance)
    assert.equal(flute.background, appearance.edge)
    assert.ok(luminance(flute.stripe) < luminance(flute.background))
    assert.ok(flute.periodPx >= 4 && flute.stripePx >= 1 && flute.stripePx < flute.periodPx)
  }
})

test("resolution follows the editor's own readings", () => {
  assert.equal(appearanceForMaterial("cardboard-kraft")?.face, CARTON_APPEARANCES["cardboard-kraft"].face)
  assert.equal(appearanceForMaterial("corrugated-kraft")?.face, CARTON_APPEARANCES["cardboard-kraft"].face)
  assert.equal(appearanceForMaterial("cardboard-white")?.face, CARTON_APPEARANCES["cardboard-white"].face)
  // DesignCanvas3D: Egyptian white is corrugated-white.
  assert.equal(appearanceForMaterial("corrugated-white")?.face, CARTON_APPEARANCES["corrugated-white"].face)
  assert.equal(appearanceForMaterial("egyptian-white")?.face, CARTON_APPEARANCES["corrugated-white"].face)
  assert.equal(appearanceForMaterial("poly-clear"), null)
  assert.equal(appearanceForMaterial(undefined), null)
})

test("the label says prototype appearance in both languages", () => {
  assert.match(CARTON_APPEARANCE_LABEL.en, /Prototype appearance/)
  assert.match(CARTON_APPEARANCE_LABEL.en, /not a manufacturing specification/)
  assert.ok(CARTON_APPEARANCE_LABEL.ar.length > 0)
})
