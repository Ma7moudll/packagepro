// Batch T26 item 4 — cross-check of the T23 size flow
// against the T25 dimension-label flag. The label flag
// changes only the en/ar strings in
// productConfiguration; the size flow keys off the
// dimension KEYS. This test pins that seam: with the
// label flag on, (1) the keys are unchanged, (2) the
// routed blank at the same size is byte-identical to
// the flag-off blank, and (3) the fields the new
// labels call unused are exactly the axes that do not
// move the blank, while the renamed fields still map
// to the axes they name.

import { test } from "node:test"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { productConfiguration } from "../lib/editor/product-configuration.ts"
import { setDimensionLabelRelabelForTests } from "../lib/editor/dimension-label-flags.ts"
import { generateDieline, type DielineConfig } from "../lib/editor/utils/dieline-generator.ts"
import { setDielineGenRoutingForTests } from "../lib/editor/utils/dieline-gen-bridge.ts"
import type { ModelDimensions } from "../lib/editor/state/types.ts"

// Same source-reading approach as the T23 test: the
// editor catalogue module cannot be imported under
// node strip-types.
function catalogueDims(id: string): ModelDimensions {
  const src = readFileSync(new URL("../lib/editor/data/products-data.ts", import.meta.url), "utf8")
  const start = src.indexOf("export const PRODUCTS")
  const body = src.slice(start, src.indexOf("\n]", start))
  for (const block of body.split(/\n  \{/).slice(1)) {
    if (new RegExp(`id: "${id}"`).test(block)) {
      const d = /defaultDimensions: \{ length: ([\d.]+), width: ([\d.]+), height: ([\d.]+) \}/.exec(block)
      assert.ok(d, `catalogue dims for ${id}`)
      return { length: +d[1], width: +d[2], height: +d[3] }
    }
  }
  throw new Error(`product ${id} not in catalogue`)
}

const hash = (c: DielineConfig) => createHash("sha256").update(JSON.stringify(c)).digest("hex")
const keys = (id: string) => productConfiguration(id as never).dimensions.map((d) => d.key)
const labels = (id: string) => productConfiguration(id as never).dimensions.map((d) => `${d.key}:${d.en}`)

const STRIPS = ["paper_tape", "plastic_tape", "water_activated_tape", "ribbon"]
const DEPTH_GROUP = ["envelope", "corrugated_envelope", "paper_mailer_bag", "poly_mailer_bag", "bio_poly_mailer_bag", "cotton_bag", "mesh_bag", "muslin_bag"]
const RELABELLED = [...STRIPS, ...DEPTH_GROUP]

test("label cross-check: the relabels are active with the flag on (the check is not vacuous)", () => {
  setDimensionLabelRelabelForTests(true)
  for (const id of STRIPS) assert.deepEqual(labels(id), ["length:Roll length", "width:Strip width", "height:Height (unused)"], id)
  for (const id of DEPTH_GROUP) assert.deepEqual(labels(id), ["length:Width", "width:Depth (unused)", "height:Height"], id)
  setDimensionLabelRelabelForTests(null)
})

test("label cross-check: dimension keys are identical with the label flag on and off", () => {
  for (const id of RELABELLED) {
    setDimensionLabelRelabelForTests(false)
    const off = keys(id)
    setDimensionLabelRelabelForTests(true)
    assert.deepEqual(keys(id), off, id)
  }
  setDimensionLabelRelabelForTests(null)
})

test("label cross-check: the routed blank at catalogue size is identical with the label flag on and off", () => {
  setDielineGenRoutingForTests(true)
  for (const id of RELABELLED) {
    const dims = catalogueDims(id)
    setDimensionLabelRelabelForTests(false)
    const off = generateDieline(id as never, dims)
    setDimensionLabelRelabelForTests(true)
    const on = generateDieline(id as never, dims)
    assert.equal(on.sizeWarning, undefined, id)
    assert.equal(hash(on), hash(off), id)
  }
  setDimensionLabelRelabelForTests(null)
  setDielineGenRoutingForTests(null)
})

test("label cross-check: with the label flag on, the field marked Depth (unused) is the axis that does not move the blank", () => {
  setDielineGenRoutingForTests(true)
  setDimensionLabelRelabelForTests(true)
  for (const id of ["envelope", "corrugated_envelope", "paper_mailer_bag", "cotton_bag"]) {
    const dims = catalogueDims(id)
    const base = generateDieline(id as never, dims)
    const wider = generateDieline(id as never, { ...dims, width: dims.width + 20 })
    const taller = generateDieline(id as never, { ...dims, height: dims.height + 20 })
    assert.equal(wider.sizeWarning, undefined, id)
    assert.equal(taller.sizeWarning, undefined, id)
    assert.equal(hash(wider), hash(base), `${id}: width (Depth) must not move the blank`)
    assert.notEqual(hash(taller), hash(base), `${id}: height must move the blank`)
  }
  setDimensionLabelRelabelForTests(null)
  setDielineGenRoutingForTests(null)
})

test("label cross-check: with the label flag on, Strip width still flows and Roll length / Height (unused) do not move the blank", () => {
  setDielineGenRoutingForTests(true)
  setDimensionLabelRelabelForTests(true)
  for (const id of ["paper_tape", "ribbon"]) {
    const dims = catalogueDims(id)
    const base = generateDieline(id as never, dims)
    const stripWider = generateDieline(id as never, { ...dims, width: dims.width + 10 })
    const rollLonger = generateDieline(id as never, { ...dims, length: dims.length + 1000 })
    const taller = generateDieline(id as never, { ...dims, height: dims.height + 5 })
    assert.equal(stripWider.sizeWarning, undefined, id)
    assert.notEqual(hash(stripWider), hash(base), `${id}: width (Strip width) must move the blank`)
    assert.equal(hash(rollLonger), hash(base), `${id}: length (Roll length) is recorded, not drawn`)
    assert.equal(hash(taller), hash(base), `${id}: height must not move the blank`)
  }
  setDimensionLabelRelabelForTests(null)
  setDielineGenRoutingForTests(null)
})
