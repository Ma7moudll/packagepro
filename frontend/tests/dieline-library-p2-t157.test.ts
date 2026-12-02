// T157 Phase 2 — optional generator parameters for the three
// plan PROPOSED values (mailer tuck depth, mailer dust width,
// tuck tongue depth). DRAFT / LOCAL.
//
// Every expected number is computed BY HAND from the plan
// formulas and the generators' documented formulae:
//   plan F1: mailer lid tuck depth PROPOSED = H;
//            mailer dust-flap width PROPOSED = W/2.
//   plan F4: tuck depth PROPOSED = W x 0.8.
//   generator defaults (unchanged): mailer tuck = H - t - 2,
//   mailer dust = (W + t)/2 - t - 1, tuck tongue =
//   min(25, max(10, W/2)) beyond the span W + t.
//
// PHASE-2 OUTCOME encoded here (see T157-P2-REPORT.md): the
// three values are available as OPTIONAL generator parameters
// (mailerTuckLength, mailerDustLength, tuckTongueDepth), each
// defaulting to today's formula. The repo's own checks
// (checks.ts) FAIL on the plan values (they pin the current
// formulas), so per the brief's conflict rule the Phase-1
// library layer does NOT pass them — the library assertions
// below pin the CURRENT values at the library layer, and the
// plan values at the generator level with the parameter
// passed explicitly.

import { test } from "node:test"
import assert from "node:assert/strict"
import { generateCatalogueDieline } from "../lib/dieline-gen/library.ts"
import { generateDieline } from "../lib/dieline-gen/index.ts"
import type { Dieline } from "../lib/dieline-gen/types.ts"

const panel = (d: Dieline, id: string) => {
  const p = d.panels.find((x) => x.id === id)
  assert.ok(p, `panel ${id} exists`)
  return p
}
const dustWidths = (d: Dieline) => d.panels.filter((p) => p.kind === "dust").map((p) => p.width)

// ---------- mailer: parameter mechanics ----------

test("mailer defaults 265x195x60 t=2: no parameter = today's formulas", () => {
  const d = generateDieline("mailer", { length: 265, width: 195, height: 60, thickness: 2 })
  // tuck length H - t - 2 = 56; tuck width (L + t) - 2t - 2 = 261
  assert.equal(panel(d, "tuck").height, 56)
  assert.equal(panel(d, "tuck").width, 261)
  // dust length (W + t)/2 - t - 1 = 98.5 - 3 = 95.5 (all four)
  assert.deepEqual(dustWidths(d), [95.5, 95.5, 95.5, 95.5])
  assert.equal(d.blankHeight, 574) // 56 + 197 + 62 + 197 + 62
})

test("mailer defaults: plan values via parameters (tuck = H = 60, dust = W/2 = 97.5)", () => {
  const d = generateDieline("mailer", { length: 265, width: 195, height: 60, thickness: 2 }, { mailerTuckLength: 60, mailerDustLength: 97.5 })
  assert.equal(panel(d, "tuck").height, 60)
  assert.equal(panel(d, "tuck").width, 261) // width formula untouched
  assert.deepEqual(dustWidths(d), [97.5, 97.5, 97.5, 97.5])
  assert.equal(d.blankHeight, 578) // 574 + (60 - 56)
})

test("mailer 200x150x40 t=2: formulas vs plan values", () => {
  const spec = { length: 200, width: 150, height: 40, thickness: 2 }
  const base = generateDieline("mailer", spec)
  assert.equal(panel(base, "tuck").height, 36) // 40 - 2 - 2
  assert.deepEqual(dustWidths(base), [73, 73, 73, 73]) // 152/2 - 3
  const plan = generateDieline("mailer", spec, { mailerTuckLength: 40, mailerDustLength: 75 })
  assert.equal(panel(plan, "tuck").height, 40) // = H
  assert.deepEqual(dustWidths(plan), [75, 75, 75, 75]) // = W/2
})

test("mailer 320x240x80 t=3: formulas vs plan values", () => {
  const spec = { length: 320, width: 240, height: 80, thickness: 3 }
  const base = generateDieline("mailer", spec)
  assert.equal(panel(base, "tuck").height, 75) // 80 - 3 - 2
  assert.deepEqual(dustWidths(base), [117.5, 117.5, 117.5, 117.5]) // 243/2 - 4
  const plan = generateDieline("mailer", spec, { mailerTuckLength: 80, mailerDustLength: 120 })
  assert.equal(panel(plan, "tuck").height, 80) // = H
  assert.deepEqual(dustWidths(plan), [120, 120, 120, 120]) // = W/2
})

// ---------- mailer: library layer keeps current values ----------

test("library mailer_box: conflict rule — current formula values kept", () => {
  const d = generateCatalogueDieline("mailer_box")
  assert.equal(panel(d, "tuck").height, 56)
  assert.deepEqual(dustWidths(d), [95.5, 95.5, 95.5, 95.5])
  const other = generateCatalogueDieline("mailer_box", { length: 200, width: 150, height: 40, thickness: 2 })
  assert.equal(panel(other, "tuck").height, 36)
  assert.deepEqual(dustWidths(other), [73, 73, 73, 73])
})

// ---------- tuck: parameter mechanics ----------

test("tuck defaults 150x100x200 t=1: no parameter = span + clamped tongue", () => {
  const d = generateDieline("tuck", { length: 150, width: 100, height: 200, thickness: 1 })
  // span = W + t = 101; tongue = min(25, max(10, W/2)) = 25; total 126
  assert.equal(panel(d, "tuck-top").height, 126)
  assert.equal(panel(d, "tuck-bottom").height, 126)
})

test("tuck defaults: tongue parameter moves only the lead edge (closure stays = span)", () => {
  const spec = { length: 150, width: 100, height: 200, thickness: 1 }
  for (const opts of [{}, { tuckTongueDepth: 80 }]) {
    const d = generateDieline("tuck", spec, opts)
    const hinge = d.folds.find((f) => !f.internal && f.between[1] === "tuck-top")
    const crease = d.folds.find((f) => f.internal && f.between[0] === "tuck-top")
    assert.ok(hinge && crease)
    // the internal crease (where the tongue bends) sits exactly
    // one span (W + t = 101) from the hinge, parameter or not:
    // the closure segment's depth IS the opening span and is
    // not a free parameter (see T157-P2-REPORT.md, Q-P2-3)
    assert.equal(Math.abs(crease.from.y - hinge.from.y), 101)
  }
  const plan = generateDieline("tuck", spec, { tuckTongueDepth: 80 })
  assert.equal(panel(plan, "tuck-top").height, 181) // 101 + 80
})

test("tuck other sizes: tongue default clamp vs parameter", () => {
  // W = 60: span 61; default tongue min(25, max(10, 30)) = 25; plan W x 0.8 = 48
  const a = { length: 120, width: 60, height: 150, thickness: 1 }
  assert.equal(panel(generateDieline("tuck", a), "tuck-top").height, 86)
  assert.equal(panel(generateDieline("tuck", a, { tuckTongueDepth: 48 }), "tuck-top").height, 109)
  // W = 180: span 181; default tongue min(25, max(10, 90)) = 25; plan W x 0.8 = 144
  const b = { length: 200, width: 180, height: 250, thickness: 1 }
  assert.equal(panel(generateDieline("tuck", b), "tuck-top").height, 206)
  assert.equal(panel(generateDieline("tuck", b, { tuckTongueDepth: 144 }), "tuck-top").height, 325)
})

test("library folding_carton: conflict rule — current construction kept", () => {
  const d = generateCatalogueDieline("folding_carton")
  assert.equal(panel(d, "tuck-top").height, 126) // closure 101 + tongue 25, as Phase 1
  assert.equal(panel(d, "tuck-bottom").height, 126)
})

// ---------- edge cases (Phase-1 layer validation unchanged) ----------

test("library validation still rejects zero/negative dimensions", () => {
  assert.throws(() => generateCatalogueDieline("mailer_box", { height: 0 }), RangeError)
  assert.throws(() => generateCatalogueDieline("mailer_box", { width: -5 }), RangeError)
  assert.throws(() => generateCatalogueDieline("folding_carton", { length: 0 }), RangeError)
})
