// Batch T18 — sewnbag / strip / footprint: FLAT PATTERNS
// and PLAN OUTLINES for the eight products the T15
// coverage matrix classed "not representable" (the sewn
// drawstring bags, the tape and ribbon rolls, the stamp
// ink pad). These are prototypes: a pattern is not a
// production dieline and no manufacturing claims are
// made. Spec contract for all three types (the
// flat-pattern contract): height is the nominal
// thickness and must equal thickness.
//
// Catalogue mappings (stated in each generator):
//   sewnbag:   length = catalogue width (finished bag
//              width), width = catalogue height
//              (finished bag height); the catalogue's
//              middle field is not a pattern dimension.
//   strip:     width = catalogue width, height =
//              thickness = catalogue height (1); length
//              = the cut segment length, entered
//              directly — the roll length is not a spec
//              dimension.
//   footprint: length = catalogue length, width =
//              catalogue width; the catalogue height is
//              the product's third dimension, not a plan
//              dimension.

import { test } from "node:test"
import assert from "node:assert/strict"
import { generateDieline, checkDieline } from "../lib/dieline-gen/index.ts"
import type { BoxSpec, DielineOptions } from "../lib/dieline-gen/index.ts"

type Type = "sewnbag" | "strip" | "footprint"
const gen = (type: Type, spec: BoxSpec, options?: Partial<DielineOptions>) => generateDieline(type, spec, options)
function clean(type: Type, spec: BoxSpec, options?: Partial<DielineOptions>) {
  const d = gen(type, spec, options)
  const report = checkDieline(d)
  assert.deepEqual(report.failures, [], `${type} ${JSON.stringify(spec)} ${JSON.stringify(options ?? {})}`)
  return d
}
const byId = (d: ReturnType<typeof gen>, id: string) => {
  const p = d.panels.find((p) => p.id === id)
  assert.ok(p, `panel ${id} exists`)
  return p
}

// ---------- sewnbag ----------

test("sewnbag: cotton bag at catalogue size is clean, 4 panels / 2 folds / 0 features", () => {
  const d = clean("sewnbag", { length: 300, width: 400, height: 2, thickness: 2 })
  assert.equal(d.panels.length, 4)
  assert.equal(d.folds.length, 2)
  assert.equal(d.features.length, 0)
  // stated defaults: seamAllowance 10, casingHeight 25, layoutGap 10
  assert.equal(byId(d, "body-1").width, 320) // 300 + 2 x 10
  assert.equal(byId(d, "body-1").height, 410) // 400 + 10
  assert.equal(byId(d, "casing-1").height, 25)
  assert.equal(byId(d, "body-2").polygon[0].x, 330) // 320 + gap 10
  assert.equal(d.blankWidth, 650)
  assert.equal(d.blankHeight, 435)
})

test("sewnbag: mesh and muslin bags at catalogue sizes are clean", () => {
  clean("sewnbag", { length: 200, width: 300, height: 2, thickness: 2 })
  clean("sewnbag", { length: 150, width: 200, height: 1, thickness: 1 })
})

test("sewnbag: custom stated parameters restate the layout", () => {
  const d = clean("sewnbag", { length: 200, width: 300, height: 2, thickness: 2 }, { seamAllowance: 12, casingHeight: 30, layoutGap: 5 })
  assert.equal(byId(d, "body-1").width, 224)
  assert.equal(byId(d, "body-1").height, 312)
  assert.equal(byId(d, "casing-1").height, 30)
  assert.equal(byId(d, "body-2").polygon[0].x, 229) // 224 + gap 5
})

test("sewnbag: casing guard — casingHeight must be less than the finished height", () => {
  // the guard is reachable below the 200 mm option cap:
  // a 150 mm finished height with a 150 mm casing
  assert.throws(() => gen("sewnbag", { length: 150, width: 150, height: 2, thickness: 2 }, { casingHeight: 150 }), /casingHeight 150 mm must be less than the finished bag height 150 mm/)
  assert.throws(() => gen("sewnbag", { length: 150, width: 150, height: 2, thickness: 2 }, { casingHeight: 175 }), /must be less than the finished bag height/)
  clean("sewnbag", { length: 150, width: 150, height: 2, thickness: 2 }, { casingHeight: 149 })
})

test("sewnbag: layout guard — the two pieces must not touch", () => {
  assert.throws(() => gen("sewnbag", { length: 200, width: 300, height: 2, thickness: 2 }, { layoutGap: 0 }), /layoutGap must be greater than 0 mm for a sewn bag/)
})

test("sewnbag: layout guard boundary — small positive gaps are clean", () => {
  // pins the guard's threshold: any gap above 0 separates
  // the pieces; the guard must not fire at 0.5 or 2
  clean("sewnbag", { length: 200, width: 300, height: 2, thickness: 2 }, { layoutGap: 0.5 })
  clean("sewnbag", { length: 200, width: 300, height: 2, thickness: 2 }, { layoutGap: 2 })
})

test("sewnbag: option ranges are enforced before the guard", () => {
  const spec: BoxSpec = { length: 200, width: 300, height: 2, thickness: 2 }
  assert.throws(() => gen("sewnbag", spec, { seamAllowance: 0 }), /seamAllowance must be between 0 and 50 mm/)
  assert.throws(() => gen("sewnbag", spec, { seamAllowance: 51 }), /seamAllowance must be between 0 and 50 mm/)
  assert.throws(() => gen("sewnbag", spec, { casingHeight: 0 }), /casingHeight must be between 0 and 200 mm/)
  assert.throws(() => gen("sewnbag", spec, { casingHeight: 201 }), /casingHeight must be between 0 and 200 mm/)
  assert.throws(() => gen("sewnbag", spec, { layoutGap: -1 }), /layoutGap must be between 0 and 100 mm/)
  assert.throws(() => gen("sewnbag", spec, { layoutGap: 101 }), /layoutGap must be between 0 and 100 mm/)
})

test("sewnbag: flat-pattern validation — height must equal thickness", () => {
  assert.throws(() => gen("sewnbag", { length: 200, width: 300, height: 3, thickness: 2 }), /for a flat pattern, height is the nominal thickness and must equal thickness/)
  assert.throws(() => gen("sewnbag", { length: 200, width: 300, height: 11, thickness: 11 }), /height \(nominal thickness\) must be between 0.3 and 10 mm for a flat pattern/)
})

test("sewnbag: dimension grid is clean", () => {
  for (const L of [150, 200, 300]) for (const B of [200, 300, 400]) for (const t of [1, 2]) {
    clean("sewnbag", { length: L, width: B, height: t, thickness: t })
  }
})

// ---------- strip ----------

test("strip: paper tape segment at catalogue width is clean, 1 panel", () => {
  const d = clean("strip", { length: 1000, width: 50, height: 1, thickness: 1 })
  assert.equal(d.panels.length, 1)
  assert.equal(d.folds.length, 0)
  assert.equal(d.features.length, 0)
  assert.equal(d.blankWidth, 1000)
  assert.equal(d.blankHeight, 50)
})

test("strip: water-activated tape and ribbon widths are clean", () => {
  clean("strip", { length: 762, width: 70, height: 1, thickness: 1 })
  clean("strip", { length: 500, width: 25, height: 1, thickness: 1 })
  clean("strip", { length: 250, width: 50, height: 1, thickness: 1 })
})

test("strip: flat-pattern validation — height must equal thickness", () => {
  assert.throws(() => gen("strip", { length: 500, width: 50, height: 2, thickness: 1 }), /for a flat pattern, height is the nominal thickness and must equal thickness/)
  assert.throws(() => gen("strip", { length: 500, width: 50, height: 0.2, thickness: 0.2 }), /height \(nominal thickness\) must be between 0.3 and 10 mm for a flat pattern/)
})

test("strip: segment length grid is clean", () => {
  for (const L of [25, 100, 500, 1200]) for (const W of [25, 50, 70]) {
    clean("strip", { length: L, width: W, height: 1, thickness: 1 })
  }
})

// ---------- footprint ----------

test("footprint: stamp ink pad at catalogue plan size is clean, 48 vertices", () => {
  const d = clean("footprint", { length: 50, width: 50, height: 1, thickness: 1 })
  assert.equal(d.panels.length, 1)
  assert.equal(d.folds.length, 0)
  assert.equal(d.features.length, 0)
  assert.equal(byId(d, "footprint").polygon.length, 48)
  assert.equal(byId(d, "footprint").width, 50)
  assert.equal(byId(d, "footprint").height, 50)
})

test("footprint: radius 0 is a plain rectangle; radius at half the smaller side is clean", () => {
  const d = clean("footprint", { length: 50, width: 50, height: 1, thickness: 1 }, { cornerRadius: 0 })
  assert.equal(byId(d, "footprint").polygon.length, 4)
  clean("footprint", { length: 50, width: 50, height: 1, thickness: 1 }, { cornerRadius: 25 })
  clean("footprint", { length: 120, width: 80, height: 2, thickness: 2 }, { cornerRadius: 40 })
})

test("footprint: corner radius guard and option ranges", () => {
  const spec: BoxSpec = { length: 50, width: 50, height: 1, thickness: 1 }
  assert.throws(() => gen("footprint", spec, { cornerRadius: 26 }), /cornerRadius 26 mm is larger than half the smaller plan side/)
  assert.throws(() => gen("footprint", spec, { cornerRadius: 101 }), /cornerRadius must be between 0 and 100 mm/)
  assert.throws(() => gen("footprint", spec, { cornerRadius: -1 }), /cornerRadius must be between 0 and 100 mm/)
  assert.throws(() => gen("footprint", spec, { arcSegments: 46 }), /arcSegments must be an integer between 8 and 360 and divisible by 4/)
})

test("footprint: flat-pattern validation — height must equal thickness", () => {
  assert.throws(() => gen("footprint", { length: 50, width: 50, height: 2, thickness: 1 }), /for a flat pattern, height is the nominal thickness and must equal thickness/)
})

test("footprint: plan grid is clean", () => {
  for (const L of [50, 100, 200]) for (const W of [50, 80]) for (const r of [0, 5, 20]) {
    if (r > Math.min(L, W) / 2) continue
    clean("footprint", { length: L, width: W, height: 1, thickness: 1 }, { cornerRadius: r })
  }
  clean("footprint", { length: 90, width: 60, height: 1, thickness: 1 }, { arcSegments: 8 })
  clean("footprint", { length: 90, width: 60, height: 1, thickness: 1 }, { arcSegments: 360 })
})
