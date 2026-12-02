// Batch T19 — representation changes for two T18 limits.
//
// (a) strip: the catalogue roll lengths (50000 mm tapes,
// 10000 mm ribbon) are not spec dimensions and are not
// drawn. They are now representable as a recorded field:
// the option rollLength carries the full roll length on
// the produced dieline's options while the drawing stays
// one cut segment. Recorded, not drawn — the tests pin
// that the geometry is identical with and without it.
//
// (b) footprint: the stamp ink pad's catalogue height
// (30 mm) is not a plan dimension. It is now
// representable as a recorded field: the option
// bodyHeight carries the product's stated height on the
// dieline's options. It does not enter the outline, does
// not change any vertex, and does not make the plan
// outline a box dieline — the tests pin the outline is
// vertex-for-vertex identical with and without it.

import { test } from "node:test"
import assert from "node:assert/strict"
import { generateDieline, checkDieline } from "../lib/dieline-gen/index.ts"
import type { BoxSpec, DielineOptions } from "../lib/dieline-gen/index.ts"

function clean(type: "strip" | "footprint", spec: BoxSpec, options?: Partial<DielineOptions>) {
  const d = generateDieline(type, spec, options)
  const report = checkDieline(d)
  assert.deepEqual(report.failures, [], `${type} ${JSON.stringify(spec)} ${JSON.stringify(options ?? {})}`)
  return d
}

// ---------- strip: rollLength ----------

test("strip: the catalogue tape roll length is recorded, not drawn", () => {
  const withRoll = clean("strip", { length: 1000, width: 50, height: 1, thickness: 1 }, { rollLength: 50000 })
  const plain = clean("strip", { length: 1000, width: 50, height: 1, thickness: 1 })
  assert.equal(withRoll.options.rollLength, 50000)
  assert.equal(plain.options.rollLength, 0)
  // not drawn: the segment geometry is identical
  assert.deepEqual(withRoll.panels, plain.panels)
  assert.equal(withRoll.blankWidth, plain.blankWidth)
  assert.equal(withRoll.blankHeight, plain.blankHeight)
  assert.match(withRoll.styleNote, /roll length 50000 mm is recorded/)
})

test("strip: the catalogue ribbon roll length is recorded", () => {
  const d = clean("strip", { length: 500, width: 25, height: 1, thickness: 1 }, { rollLength: 10000 })
  assert.equal(d.options.rollLength, 10000)
  assert.equal(d.blankWidth, 500)
})

test("strip: a roll of exactly one segment is coherent", () => {
  const d = clean("strip", { length: 1000, width: 50, height: 1, thickness: 1 }, { rollLength: 1000 })
  assert.equal(d.options.rollLength, 1000)
})

test("strip: a recorded roll shorter than one segment is rejected", () => {
  assert.throws(() => generateDieline("strip", { length: 1000, width: 50, height: 1, thickness: 1 }, { rollLength: 999 }), /rollLength 999 mm is shorter than the cut segment length 1000 mm/)
  assert.throws(() => generateDieline("strip", { length: 1000, width: 50, height: 1, thickness: 1 }, { rollLength: 2 }), /shorter than the cut segment/)
  assert.throws(() => generateDieline("strip", { length: 1000, width: 50, height: 1, thickness: 1 }, { rollLength: 0.3 }), /shorter than the cut segment/)
})

test("strip: rollLength range is enforced", () => {
  assert.throws(() => generateDieline("strip", { length: 1000, width: 50, height: 1, thickness: 1 }, { rollLength: -1 }), /rollLength must be between 0 and 100000 mm/)
  assert.throws(() => generateDieline("strip", { length: 1000, width: 50, height: 1, thickness: 1 }, { rollLength: 100001 }), /rollLength must be between 0 and 100000 mm/)
})

// ---------- footprint: bodyHeight ----------

test("footprint: the catalogue pad height is recorded, not drawn", () => {
  const withBody = clean("footprint", { length: 50, width: 50, height: 1, thickness: 1 }, { bodyHeight: 30 })
  const plain = clean("footprint", { length: 50, width: 50, height: 1, thickness: 1 })
  assert.equal(withBody.options.bodyHeight, 30)
  assert.equal(plain.options.bodyHeight, 0)
  // not drawn: the plan outline is vertex-for-vertex identical
  assert.deepEqual(withBody.panels, plain.panels)
  assert.equal(withBody.blankWidth, plain.blankWidth)
  assert.equal(withBody.blankHeight, plain.blankHeight)
  assert.match(withBody.styleNote, /body height 30 mm is recorded/)
})

test("footprint: bodyHeight does not enter the outline at any radius", () => {
  for (const cornerRadius of [0, 5, 25]) {
    const a = clean("footprint", { length: 80, width: 60, height: 1, thickness: 1 }, { cornerRadius, bodyHeight: 30 })
    const b = clean("footprint", { length: 80, width: 60, height: 1, thickness: 1 }, { cornerRadius })
    assert.deepEqual(a.panels, b.panels)
  }
})

test("footprint: a small recorded bodyHeight is still reported as recorded", () => {
  // hardening (mutation): pins the recorded-branch
  // threshold at exactly 0 — a threshold of 0.5 would
  // misreport 0.3, a threshold of 3 would misreport 2
  const a = clean("footprint", { length: 50, width: 50, height: 1, thickness: 1 }, { bodyHeight: 0.3 })
  assert.match(a.styleNote, /body height 0.3 mm is recorded/)
  const b = clean("footprint", { length: 50, width: 50, height: 1, thickness: 1 }, { bodyHeight: 2 })
  assert.match(b.styleNote, /body height 2 mm is recorded/)
})

test("footprint: bodyHeight range is enforced", () => {
  assert.throws(() => generateDieline("footprint", { length: 50, width: 50, height: 1, thickness: 1 }, { bodyHeight: -1 }), /bodyHeight must be between 0 and 200 mm/)
  assert.throws(() => generateDieline("footprint", { length: 50, width: 50, height: 1, thickness: 1 }, { bodyHeight: 201 }), /bodyHeight must be between 0 and 200 mm/)
})
