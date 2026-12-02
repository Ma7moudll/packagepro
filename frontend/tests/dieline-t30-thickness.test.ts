// Batch T30 — thickness in the size flow (prototype,
// route A of the batch T28 Part 2 plan: an entered
// value, no per-material table).
//
// Pins:
// - specForProduct takes an optional entered thickness
//   and uses it in place of the stated per-type
//   assumption for the folded/walled types, the
//   envelope, the pocket (height = thickness by
//   contract) and cup/tube/pouch.
// - For the contract types whose spec height IS the
//   nominal thickness (bag, flat, disc, sewnbag,
//   strip, footprint) an entered value is NOT applied
//   in this prototype — their specs are unchanged.
// - The dispatcher honours an entered thickness only
//   behind NEXT_PUBLIC_DIELINE_THICKNESS (default
//   off): flag off, the output is exactly the
//   pre-T30 output even when a thickness is passed.
// - An out-of-range entered thickness surfaces
//   through the batch T23 sizeWarning channel, and
//   the message names the thickness.

import { test } from "node:test"
import assert from "node:assert/strict"

import { specForProduct } from "../lib/dieline-gen/render-prototype.ts"
import {
  dielineConfigFromLibrary,
  dielineThicknessEnabled,
  setDielineGenRoutingForTests,
  setDielineThicknessForTests,
} from "../lib/editor/utils/dieline-gen-bridge.ts"
import { generateDieline, generateLegacyDieline } from "../lib/editor/utils/dieline-generator.ts"
import type { ProductType } from "../lib/editor/state/types.ts"

const TUCK = { length: 100, width: 80, height: 120 }
const MAILER = { length: 265, width: 195, height: 60 }

test("specForProduct uses an entered thickness in place of the stated assumptions", () => {
  assert.equal(specForProduct("folding_carton", TUCK).spec.thickness, 1.5)
  assert.equal(specForProduct("folding_carton", TUCK, 4).spec.thickness, 4)
  assert.equal(specForProduct("mailer_box", MAILER, 0.8).spec.thickness, 0.8)
  assert.equal(specForProduct("shipping_box", MAILER, 3).spec.thickness, 3)
  assert.equal(specForProduct("smoothie_cup", TUCK, 0.9).spec.thickness, 0.9)
})

test("envelope: entered thickness replaces the board assumption, the flap depth stays 40", () => {
  const env = specForProduct("envelope", { length: 350, width: 5, height: 250 }, 2)
  assert.equal(env.spec.thickness, 2)
  assert.equal(env.spec.height, 40)
})

test("pocket: height = thickness by contract, so an entered thickness sets both", () => {
  const p = specForProduct("corrugated_envelope", { length: 350, width: 5, height: 250 }, 3)
  assert.equal(p.spec.thickness, 3)
  assert.equal(p.spec.height, 3)
})

test("contract types: an entered thickness is not applied in this prototype", () => {
  const bag = specForProduct("poly_mailer_bag", { length: 200, width: 100, height: 300 }, 4)
  assert.deepEqual({ h: bag.spec.height, t: bag.spec.thickness }, { h: 1, t: 1 })
  const ribbon = specForProduct("ribbon", { length: 50, width: 20, height: 10 }, 4)
  assert.deepEqual({ h: ribbon.spec.height, t: ribbon.spec.thickness }, { h: 1, t: 1 })
})

test("the thickness flag defaults off", () => {
  setDielineThicknessForTests(null)
  assert.equal(dielineThicknessEnabled(), false)
})

test("flag off: a passed thickness changes nothing anywhere", () => {
  setDielineGenRoutingForTests(true)
  setDielineThicknessForTests(false)
  try {
    assert.deepEqual(
      generateDieline("folding_carton" as ProductType, TUCK, 4),
      generateDieline("folding_carton" as ProductType, TUCK),
    )
    assert.deepEqual(
      generateDieline("folding_carton" as ProductType, TUCK, 20),
      generateDieline("folding_carton" as ProductType, TUCK),
    )
  } finally {
    setDielineGenRoutingForTests(null)
    setDielineThicknessForTests(null)
  }
})

test("flag on: an entered thickness changes the routed blank and matches the bridge", () => {
  setDielineGenRoutingForTests(true)
  setDielineThicknessForTests(true)
  try {
    const base = generateDieline("folding_carton" as ProductType, TUCK)
    const thick = generateDieline("folding_carton" as ProductType, TUCK, 6)
    assert.notEqual(thick.width, base.width)
    assert.deepEqual(thick, dielineConfigFromLibrary("folding_carton" as ProductType, TUCK, 6))
  } finally {
    setDielineGenRoutingForTests(null)
    setDielineThicknessForTests(null)
  }
})

test("flag on: an out-of-range thickness warns through sizeWarning and names the thickness", () => {
  setDielineGenRoutingForTests(true)
  setDielineThicknessForTests(true)
  try {
    const r = generateDieline("folding_carton" as ProductType, TUCK, 20)
    assert.ok(r.sizeWarning, "a warning is shown")
    assert.match(r.sizeWarning!, /board thickness 20 mm/)
    assert.deepEqual(r.faces, generateLegacyDieline("folding_carton" as ProductType, TUCK).faces)
  } finally {
    setDielineGenRoutingForTests(null)
    setDielineThicknessForTests(null)
  }
})
