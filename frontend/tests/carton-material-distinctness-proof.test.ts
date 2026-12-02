/**
 * Carton material distinctness — the three boards must read as
 * visibly different in the 3D preview when the appearance path
 * renders them.
 *
 * Source-level pins (this file) + a rendered side-by-side image
 * (evidence attachment, this tree's own CARTON_APPEARANCES values
 * and flute parameters). This test imports ONLY the appearance
 * module (its one import is type-only), so it runs without the
 * editor dependency chain.
 *
 * PROTOTYPE APPEARANCE ONLY: the colours are illustrative values,
 * not measured from stock and not a manufacturing specification
 * (the module's own label says so, pinned below).
 */
import { test } from "node:test"
import assert from "node:assert/strict"

import {
  CARTON_APPEARANCES,
  CARTON_APPEARANCE_LABEL,
  appearanceForMaterial,
  flutePatternFor,
} from "../lib/editor/carton-material-appearance.ts"

// WCAG relative luminance (linearized sRGB) — the measure the
// module's own contrast band ([1.8, 3.2] for the flute) refers to.
function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16)
  const chan = (v: number) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * chan(n >> 16) + 0.7152 * chan((n >> 8) & 255) + 0.0722 * chan(n & 255)
}
function contrast(a: number, b: number): number {
  const [hi, lo] = a > b ? [a, b] : [b, a]
  return (hi + 0.05) / (lo + 0.05)
}

const KRAFT = CARTON_APPEARANCES["cardboard-kraft"]
const IMPORTED = CARTON_APPEARANCES["cardboard-white"]
const EGYPTIAN = CARTON_APPEARANCES["corrugated-white"]

test("the three editor codes exist and all face colours differ", () => {
  assert.ok(KRAFT && IMPORTED && EGYPTIAN)
  const faces = [KRAFT.face, IMPORTED.face, EGYPTIAN.face]
  assert.equal(new Set(faces).size, 3)
})

test("the two whites are visibly separated (the pair most likely to blend)", () => {
  const gap = contrast(luminance(IMPORTED.face), luminance(EGYPTIAN.face))
  assert.ok(gap >= 1.15, `imported vs Egyptian white face contrast ${gap.toFixed(3)} is below 1.15`)
})

test("kraft is clearly darker than both whites", () => {
  assert.ok(contrast(luminance(KRAFT.face), luminance(IMPORTED.face)) >= 2)
  assert.ok(contrast(luminance(KRAFT.face), luminance(EGYPTIAN.face)) >= 1.8)
})

test("every appearance has an edge darker than its face and a darker flute stripe", () => {
  for (const a of [KRAFT, IMPORTED, EGYPTIAN]) {
    assert.ok(luminance(a.edge) < luminance(a.face), "edge not darker than face")
    assert.ok(luminance(a.fluteStripe) < luminance(a.edge), "flute stripe not darker than edge")
  }
})

test("the flute pattern keeps its approved contrast band and duty", () => {
  for (const a of [KRAFT, IMPORTED, EGYPTIAN]) {
    const p = flutePatternFor(a)
    assert.equal(p.periodPx, 7)
    assert.equal(p.stripePx, 3)
    const c = contrast(luminance(p.background), luminance(p.stripe))
    assert.ok(c >= 1.8 && c <= 3.2, `flute contrast ${c.toFixed(2)} outside [1.8, 3.2]`)
  }
})

test("material strings resolve the way the 3D canvas reads them", () => {
  assert.equal(appearanceForMaterial("cardboard-kraft"), KRAFT)
  assert.equal(appearanceForMaterial("corrugated-kraft"), KRAFT)
  assert.equal(appearanceForMaterial("cardboard-white"), IMPORTED)
  assert.equal(appearanceForMaterial("corrugated-white"), EGYPTIAN)
  assert.equal(appearanceForMaterial("egyptian-white"), EGYPTIAN)
  assert.equal(appearanceForMaterial("kraft"), KRAFT)
  assert.equal(appearanceForMaterial("white"), IMPORTED)
  assert.equal(appearanceForMaterial(undefined), null)
  assert.equal(appearanceForMaterial("poly-clear"), null)
})

test("the label says prototype, in both languages", () => {
  assert.match(CARTON_APPEARANCE_LABEL.en, /[Pp]rototype/)
  assert.match(CARTON_APPEARANCE_LABEL.ar, /تجريبي/)
})
