// Batch T23 — editor size flow on the routed dieline
// path (built on the T21 Part 1 routing prototype; the
// flag still defaults OFF).
//
// What is pinned here:
// 1. For every one of the 55 products, changing a
//    dimension that the product's spec mapping uses
//    changes the routed blank, and the routed blank
//    equals the library blank for the edited size —
//    the size the user entered is the size generated.
// 2. The full per-type axis map: which of length,
//    width and height reach the blank geometry. Axes
//    marked as not flowing are properties of the
//    stated spec mapping (see render-prototype.ts):
//    strip length is the recorded roll length, not the
//    segment size; footprint height is the recorded
//    body height; pocket / bag / flat / sewnbag read
//    the plan width from the height field; disc uses
//    length as the diameter; envelope reads the
//    internal width from the height field (T21 Part 2).
// 3. A size outside the generator's ranges produces a
//    visible sizeWarning on the returned config and
//    the approximate fallback at the entered size —
//    the size is never changed or clamped silently.
// 4. With the flag off, none of this runs: no warning
//    is ever attached.

import { test } from "node:test"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

// The editor catalogue module cannot be imported under
// node strip-types (it has an extensionless runtime
// import), so the product list and default dimensions
// are read from its source — the same approach as the
// T20 render-prototype test.
function catalogue(): { id: string; dims: ModelDimensions }[] {
  const src = readFileSync(new URL("../lib/editor/data/products-data.ts", import.meta.url), "utf8")
  const start = src.indexOf("export const PRODUCTS")
  const body = src.slice(start, src.indexOf("\n]", start))
  const out: { id: string; dims: ModelDimensions }[] = []
  for (const block of body.split(/\n  \{/).slice(1)) {
    const id = /id: "([a-z0-9_]+)"/.exec(block)?.[1]
    const d = /defaultDimensions: \{ length: ([\d.]+), width: ([\d.]+), height: ([\d.]+) \}/.exec(block)
    if (id && d) out.push({ id, dims: { length: +d[1], width: +d[2], height: +d[3] } })
  }
  return out
}
const PRODUCTS = catalogue().map((p) => ({ id: p.id as never, defaultDimensions: p.dims }))
import { PRODUCT_RENDER_TYPES, specForProduct } from "../lib/dieline-gen/render-prototype.ts"
import { generateDieline as generateLibraryDieline } from "../lib/dieline-gen/index.ts"
import { generateDieline, generateLegacyDieline, type DielineConfig } from "../lib/editor/utils/dieline-generator.ts"
import { setDielineGenRoutingForTests } from "../lib/editor/utils/dieline-gen-bridge.ts"
import type { ModelDimensions } from "../lib/editor/state/types.ts"

const hash = (c: DielineConfig) => createHash("sha256").update(JSON.stringify(c)).digest("hex")

// axes that change the blank geometry, per generator
// type: [length, width, height]
const FLOW_AXES: Record<string, [boolean, boolean, boolean]> = {
  mailer: [true, true, true], pizza: [true, true, true], pillow: [true, true, true],
  rsc: [true, true, true], snaplock: [true, true, true], autobottom: [true, true, true],
  tuck: [true, true, true], sleeve: [true, true, true], carrier: [true, true, true],
  rigid: [true, true, true], rigid_magnetic: [true, true, true], magnethinge: [true, true, true],
  cup: [true, true, true], tube: [true, true, true], pouch: [true, true, true],
  envelope: [true, false, true],
  pocket: [true, false, true], bag: [true, false, true], flat: [true, false, true],
  sewnbag: [true, false, true],
  disc: [true, false, false],
  strip: [false, true, false],
  footprint: [true, true, false],
}
const AXES = ["length", "width", "height"] as const
const DELTA = 10
// the cup's length is its bottom diameter and must stay
// below the top diameter (the catalogue row is
// 80 bottom / 90 top), so its length probe uses +5
const DELTA_FOR: Record<string, Partial<Record<string, number>>> = { cup: { length: 5 } }
const deltaFor = (type: string, axis: string) => DELTA_FOR[type]?.[axis] ?? DELTA
// the edited-size probe axis per type (default: the
// first flowing axis). strip: length is the recorded
// roll length, so the probe is width. tube: length and
// width are the coupled cross-section (see the axis-map
// test), so the probe is height.
const PROBE_AXIS: Record<string, string> = { strip: "width", tube: "height" }

function libraryBlank(id: string, dims: ModelDimensions): { width: number; height: number } {
  const type = PRODUCT_RENDER_TYPES[id]
  const { spec, options } = specForProduct(id, dims)
  const d = generateLibraryDieline(type, spec, options)
  return { width: d.blankWidth * 0.5, height: d.blankHeight * 0.5 }
}

test("size flow: all 55 products route cleanly at their catalogue size, with no warning", () => {
  setDielineGenRoutingForTests(true)
  assert.equal(PRODUCTS.length, 55)
  for (const p of PRODUCTS) {
    const c = generateDieline(p.id, p.defaultDimensions)
    assert.equal(c.sizeWarning, undefined, `${p.id} warned at its catalogue size`)
    const blank = libraryBlank(p.id, p.defaultDimensions)
    assert.equal(c.width, blank.width, `${p.id} blank width is not the library blank`)
    assert.equal(c.height, blank.height, `${p.id} blank height is not the library blank`)
  }
  setDielineGenRoutingForTests(null)
})

test("size flow: an edited size is the generated size, for every product", () => {
  setDielineGenRoutingForTests(true)
  for (const p of PRODUCTS) {
    const type = PRODUCT_RENDER_TYPES[p.id]
    const flow = FLOW_AXES[type]
    const axis = (PROBE_AXIS[type] ?? AXES[flow.findIndex(Boolean)]) as typeof AXES[number]
    const edited: ModelDimensions = { ...p.defaultDimensions, [axis]: p.defaultDimensions[axis] + deltaFor(type, axis) }
    const before = generateDieline(p.id, p.defaultDimensions)
    const after = generateDieline(p.id, edited)
    assert.equal(after.sizeWarning, undefined, `${p.id} warned at the edited size`)
    assert.notEqual(hash(after), hash(before), `${p.id}: changing ${axis} did not change the dieline`)
    const blank = libraryBlank(p.id, edited)
    assert.equal(after.width, blank.width, `${p.id}: blank width is not the library blank at the edited size`)
    assert.equal(after.height, blank.height, `${p.id}: blank height is not the library blank at the edited size`)
  }
  setDielineGenRoutingForTests(null)
})

test("size flow: the per-type axis map holds for every product", () => {
  setDielineGenRoutingForTests(true)
  for (const p of PRODUCTS) {
    const type = PRODUCT_RENDER_TYPES[p.id]
    const flow = FLOW_AXES[type]
    const base = hash(generateDieline(p.id, p.defaultDimensions))
    AXES.forEach((axis, i) => {
      const edited: ModelDimensions = { ...p.defaultDimensions, [axis]: p.defaultDimensions[axis] + deltaFor(type, axis) }
      const c = generateDieline(p.id, edited)
      if (type === "tube" && axis !== "height") {
        // the tube's length and width are one coupled
        // cross-section: the generator's checker
        // restates one from the other, so changing one
        // alone is a size that does not fit — it warns
        // (T23) rather than silently falling back
        assert.match(c.sizeWarning ?? "", /folded internal width/, `${p.id}: ${axis} alone should warn about the coupled cross-section`)
        return
      }
      assert.equal(c.sizeWarning, undefined, `${p.id}: ${axis}+${deltaFor(type, axis)} unexpectedly warned`)
      assert.equal(hash(c) !== base, flow[i], `${p.id} (${type}): ${axis} flow should be ${flow[i]}`)
    })
  }
  setDielineGenRoutingForTests(null)
})

test("size flow: an out-of-range size warns visibly and is not clamped", () => {
  setDielineGenRoutingForTests(true)
  const dims: ModelDimensions = { length: 5000, width: 200, height: 100 }
  const c = generateDieline("mailer_box", dims)
  assert.ok(c.sizeWarning, "no warning for an out-of-range length")
  assert.match(c.sizeWarning!, /does not fit/)
  assert.match(c.sizeWarning!, /must be between/)
  assert.match(c.sizeWarning!, /not changed or clamped/)
  // the fallback shown is the legacy dieline at the
  // size entered — not a clamped library dieline
  const legacy = generateLegacyDieline("mailer_box", dims)
  assert.equal(hash(c), hash({ ...legacy, sizeWarning: c.sizeWarning }))
  assert.notEqual(legacy.width, generateLegacyDieline("mailer_box", { length: 300, width: 200, height: 100 }).width)
  setDielineGenRoutingForTests(null)
})

test("size flow: the envelope internal-width floor warns (height field, T21 Part 2 reading)", () => {
  setDielineGenRoutingForTests(true)
  const c = generateDieline("envelope", { length: 350, width: 5, height: 10 })
  assert.ok(c.sizeWarning)
  assert.match(c.sizeWarning!, /must be between 25 and 1200/)
  setDielineGenRoutingForTests(null)
})

test("size flow: a recorded roll length shorter than the segment warns instead of falling back silently", () => {
  setDielineGenRoutingForTests(true)
  const c = generateDieline("paper_tape", { length: 500, width: 50, height: 10 })
  assert.ok(c.sizeWarning)
  assert.match(c.sizeWarning!, /rollLength 500 mm is shorter than the cut segment length 1000 mm/)
  setDielineGenRoutingForTests(null)
})

test("size flow: flag off never warns and stays the legacy output", () => {
  setDielineGenRoutingForTests(false)
  const dims: ModelDimensions = { length: 5000, width: 200, height: 100 }
  const c = generateDieline("mailer_box", dims)
  assert.equal(c.sizeWarning, undefined)
  assert.equal(hash(c), hash(generateLegacyDieline("mailer_box", dims)))
  setDielineGenRoutingForTests(null)
})
