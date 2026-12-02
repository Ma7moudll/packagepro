// Batch T31 addendum B — the thickness input must
// not be offered silently where it cannot apply.
//
// Pins:
// - thicknessAppliesToProduct is false for exactly
//   the 22 products whose generator type is a
//   contract type (bag, flat, disc, sewnbag, strip,
//   footprint) — the sidebar shows a note for those
//   instead of the input (source-pinned below);
// - entered values of 0 and negative numbers are
//   rejected through the sizeWarning channel, naming
//   the value, never silently used or clamped;
// - ModelState.thickness survives a JSON round trip.
//   HONEST SCOPE (batch T32 addendum): that test
//   covers the serialisation FORMAT only — a plain
//   object through JSON.stringify/parse. It does
//   NOT exercise the editor store's real save/load
//   code (lib/editor/state/store.ts), which is not
//   importable under the node strip-types runner;
//   the store side is source-pinned in the batch
//   T30 wiring tests instead. The snapshot half of
//   the round-trip test DOES run real code
//   (invalidateStaleStoredSnapshot from
//   stored-snapshot.ts).

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

import { PRODUCT_RENDER_TYPES } from "../lib/dieline-gen/render-prototype.ts"
import {
  thicknessAppliesToProduct,
  setDielineGenRoutingForTests,
  setDielineThicknessForTests,
} from "../lib/editor/utils/dieline-gen-bridge.ts"
import { generateDieline } from "../lib/editor/utils/dieline-generator.ts"
import { invalidateStaleStoredSnapshot } from "../lib/editor/state/stored-snapshot.ts"
import type { ProductType } from "../lib/editor/state/types.ts"

const CONTRACT = new Set(["bag", "flat", "disc", "sewnbag", "strip", "footprint"])
const TUCK = { length: 100, width: 80, height: 120 }

test("the input applies to exactly the non-contract products (22 contract products)", () => {
  const contractIds = Object.entries(PRODUCT_RENDER_TYPES).filter(([, t]) => CONTRACT.has(t)).map(([id]) => id)
  assert.equal(contractIds.length, 22)
  for (const id of contractIds) assert.equal(thicknessAppliesToProduct(id), false, id)
  for (const id of ["folding_carton", "mailer_box", "envelope", "shipping_box", "rigid_box"]) {
    assert.equal(thicknessAppliesToProduct(id), true, id)
  }
  assert.equal(thicknessAppliesToProduct("no_such_product"), false)
})

test("0 and negative entered thicknesses warn by name and are never used", () => {
  setDielineGenRoutingForTests(true)
  setDielineThicknessForTests(true)
  try {
    for (const bad of [0, -2]) {
      const r = generateDieline("folding_carton" as ProductType, TUCK, bad)
      assert.ok(r.sizeWarning, `thickness ${bad} warns`)
      assert.match(r.sizeWarning!, new RegExp(`board thickness ${bad} mm`))
    }
    // And with the flag off they are ignored entirely, like any value.
    setDielineThicknessForTests(false)
    const off = generateDieline("folding_carton" as ProductType, TUCK, 0)
    assert.equal(off.sizeWarning, undefined)
  } finally {
    setDielineGenRoutingForTests(null)
    setDielineThicknessForTests(null)
  }
})

test("ModelState.thickness survives the JSON serialisation format (format only, not the store save/load code)", () => {
  const model = { type: "folding_carton", dimensions: TUCK, thickness: 2.5 }
  const loaded = JSON.parse(JSON.stringify(model))
  assert.equal(loaded.thickness, 2.5)
  const without = JSON.parse(JSON.stringify({ type: "folding_carton", dimensions: TUCK }))
  assert.equal(without.thickness, undefined)
})

test("a thickness-only edit invalidates a stored dieline snapshot", () => {
  const carrier = { note: "snapshot" }
  const base: any = {
    product: { id: "folding_carton", boxType: "tuck" },
    model: { type: "folding_carton", material: "cardboard-white", dimensions: TUCK, thickness: 1.5 },
    storedDielineSnapshot: carrier,
  }
  const edited: any = { ...base, model: { ...base.model, thickness: 3 } }
  assert.equal(invalidateStaleStoredSnapshot(base, edited).storedDielineSnapshot, undefined)
  const untouched: any = { ...base, model: { ...base.model } }
  assert.equal(invalidateStaleStoredSnapshot(base, untouched).storedDielineSnapshot, carrier)
})

test("the sidebar shows the input only where thickness applies, with a note otherwise", () => {
  const bar = readFileSync(new URL("../components/editor/layout/EditorRightSidebar.tsx", import.meta.url), "utf8")
  assert.match(bar, /thicknessAppliesToProduct\(model\.type\)/)
  assert.match(bar, /does not change this product/)
})
