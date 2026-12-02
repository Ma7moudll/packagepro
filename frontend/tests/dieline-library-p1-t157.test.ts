// T157 Phase 1 — catalogue dieline library tests. DRAFT / LOCAL.
//
// Every expected number below is computed BY HAND from the
// catalogue dimensions and the generators' DOCUMENTED formulae
// (types.ts centreline convention: a score-to-score span across
// an internal dimension D is D + t; each generator's header
// states its own formulae). Nothing is a snapshot of the output.
//
// Thicknesses (PROPOSED, from library.ts): mailer t=2,
// shipping (RSC) t=4, pizza t=2, folding carton t=1, rigid t=2.
// Defaults: slotGap 3, meetGap 2 (DEFAULT_OPTIONS).
//
// Cut vs fold in this codebase: folds are explicit FoldLine
// records (d.folds); cuts are NOT a separate list — the cut layer
// is the blank silhouette (silhouetteLoops over the panel
// polygons) plus interior feature cuts (slots and vents). The
// counts asserted are: folds = d.folds.length; cut loops =
// silhouette loop count; interior cuts = slot + vent features.

import { test } from "node:test"
import assert from "node:assert/strict"
import { generateCatalogueDieline, PHASE1_CATALOGUE } from "../lib/dieline-gen/library.ts"
import { panelScheme } from "../lib/dieline-gen/panel-scheme.ts"
import { generateDieline } from "../lib/dieline-gen/index.ts"
import { silhouetteLoops } from "../lib/dieline-gen/geometry.ts"
import type { Dieline } from "../lib/dieline-gen/types.ts"

const panel = (d: Dieline, id: string) => {
  const p = d.panels.find((x) => x.id === id)
  assert.ok(p, `panel ${id} exists`)
  return p
}
const loops = (d: Dieline) => silhouetteLoops(d.panels.map((p) => p.polygon))
const interiorCuts = (d: Dieline) => d.features.filter((f) => f.kind === "slot" || f.kind === "vent")

test("mailer_box 265x195x60 t=2: hand-computed panel sizes", () => {
  const d = generateCatalogueDieline("mailer_box")
  // bottom/lid score size (L+t) x (W+t) = 267 x 197
  assert.equal(panel(d, "bottom").width, 267)
  assert.equal(panel(d, "bottom").height, 197)
  assert.equal(panel(d, "lid").width, 267)
  assert.equal(panel(d, "lid").height, 197)
  // walls: width L+t, score height H+t = 62
  assert.equal(panel(d, "front-wall").width, 267)
  assert.equal(panel(d, "front-wall").height, 62)
  // side walls: (H+t) x (W+t) = 62 x 197
  assert.equal(panel(d, "side-wall-l").width, 62)
  assert.equal(panel(d, "side-wall-l").height, 197)
  // tuck: width (L+t) − 2t − 2 = 261, length H − t − 2 = 56
  assert.equal(panel(d, "tuck").width, 261)
  assert.equal(panel(d, "tuck").height, 56)
  // dust: length (W+t)/2 − t − 1 = 95.5, height H+t = 62
  assert.equal(panel(d, "dust-back-l").width, 95.5)
  assert.equal(panel(d, "dust-back-l").height, 62)
  // inner roll: length H − t − 1 = 57, depth (W+t) − 2t − 2 = 191
  assert.equal(panel(d, "roll-l").width, 57)
  assert.equal(panel(d, "roll-l").height, 191)
  // internal identity: score span − t recovers the internal size
  assert.equal(panel(d, "bottom").width - 2, 265)
  assert.equal(d.panels.length, 13)
  assert.equal(d.folds.length, 12)
  assert.equal(d.features.length, 0)
  assert.equal(loops(d).length, 1)
  assert.equal(interiorCuts(d).length, 0)
  // blank: width = roll 57 + wall 62 + 267 + wall 62 + roll 57;
  // height = tuck 56 + lid 197 + back 62 + bottom 197 + front 62
  assert.equal(d.blankWidth, 505)
  assert.equal(d.blankHeight, 574)
})

test("shipping_box (RSC) 300x200x150 t=4: hand-computed panel sizes", () => {
  const d = generateCatalogueDieline("shipping_box")
  // tube panels: (L+t) x (H+t) = 304 x 154 and (W+t) x (H+t) = 204 x 154
  assert.equal(panel(d, "panel-l1").width, 304)
  assert.equal(panel(d, "panel-l1").height, 154)
  assert.equal(panel(d, "panel-w1").width, 204)
  assert.equal(panel(d, "panel-w1").height, 154)
  // flap length: W/2 + t/2 − meetGap/2 = 100 + 2 − 1 = 101;
  // flap width: panel score width − slotGap = 304 − 3 = 301
  assert.equal(panel(d, "panel-l1-flap-top").width, 301)
  assert.equal(panel(d, "panel-l1-flap-top").height, 101)
  assert.equal(panel(d, "panel-w1-flap-top").width, 201)
  // glue: min(35, (W+t)/3 = 68) = 35 wide, body height 154
  assert.equal(panel(d, "glue").width, 35)
  assert.equal(panel(d, "glue").height, 154)
  assert.equal(d.panels.length, 13)
  assert.equal(d.folds.length, 12)
  assert.equal(loops(d).length, 1)
  assert.equal(interiorCuts(d).length, 0)
  // blank: width = glue 35 + 304 + 204 + 304 + 204; height = 101 + 154 + 101
  assert.equal(d.blankWidth, 1051)
  assert.equal(d.blankHeight, 356)
})

test("pizza_box 300x300x50 t=2: hand-computed panel sizes", () => {
  const d = generateCatalogueDieline("pizza_box")
  // bottom/lid score size (L+t) x (W+t) = 302 x 302
  assert.equal(panel(d, "bottom").width, 302)
  assert.equal(panel(d, "bottom").height, 302)
  assert.equal(panel(d, "lid").width, 302)
  // walls: 302 x (H+t) = 302 x 52; sides (H+t) x (W+t) = 52 x 302
  assert.equal(panel(d, "front-wall").height, 52)
  assert.equal(panel(d, "side-wall-l").width, 52)
  assert.equal(panel(d, "side-wall-l").height, 302)
  // lid side flaps: length H + t − 2 = 50, depth (W+t) − 2 = 300
  assert.equal(panel(d, "lid-flap-l").width, 50)
  assert.equal(panel(d, "lid-flap-l").height, 300)
  // lid front flap: width (L+t) − 2t − 2 = 296, height = tab 10 + body 16 = 26
  assert.equal(panel(d, "lid-front-flap").width, 296)
  assert.equal(panel(d, "lid-front-flap").height, 26)
  // dust: length (W+t)/2 − t − 1 = 148
  assert.equal(panel(d, "dust-front-r").width, 148)
  assert.equal(d.panels.length, 13)
  assert.equal(d.folds.length, 12)
  // features: 2 tabs + 2 slots + 4 vents; interior cuts = slots + vents = 6
  assert.equal(d.features.length, 8)
  assert.equal(interiorCuts(d).length, 6)
  assert.equal(loops(d).length, 1)
  // blank height: flap 26 + lid 302 + back 52 + bottom 302 + front 52 = 734
  assert.equal(d.blankHeight, 734)
  // blank width: dust reach 148 beyond each column edge:
  // (148 − 52 offset) ... column spans 52..354 in generator coords,
  // dust extends to −96 and 502 → 598 after normalisation
  assert.equal(d.blankWidth, 598)
})

test("folding_carton (tuck) 150x100x200 t=1: hand-computed panel sizes", () => {
  const d = generateCatalogueDieline("folding_carton")
  // tube: front/back (L+t) x (H+t) = 151 x 201; sides (W+t) x (H+t) = 101 x 201
  assert.equal(panel(d, "front").width, 151)
  assert.equal(panel(d, "front").height, 201)
  assert.equal(panel(d, "side-r").width, 101)
  // glue: min(15, (W+t)/2) = 15
  assert.equal(panel(d, "glue").width, 15)
  assert.equal(panel(d, "glue").height, 201)
  // tuck flap: closure width = hinge score width − slotGap = 151 − 3 = 148;
  // total length = span (W+t = 101) + tongue min(25, max(10, W/2)) = 25 → 126
  assert.equal(panel(d, "tuck-top").width, 148)
  assert.equal(panel(d, "tuck-top").height, 126)
  assert.equal(panel(d, "tuck-bottom").height, 126)
  // dust: width = side score width − slotGap = 98, length (W+t)/2 − 1 = 49.5
  assert.equal(panel(d, "dust-top-side-l").width, 98)
  assert.equal(panel(d, "dust-top-side-l").height, 49.5)
  assert.equal(d.panels.length, 11)
  assert.equal(d.folds.length, 12)
  assert.equal(loops(d).length, 1)
  // blank: width = glue 15 + 151 + 101 + 151 + 101; height = 126 + 201 + 126
  assert.equal(d.blankWidth, 519)
  assert.equal(d.blankHeight, 453)
})

test("rigid_box 200x150x80 t=2: hand-computed panel sizes", () => {
  const d = generateCatalogueDieline("rigid_box")
  // base: bottom (L+t) x (W+t) = 202 x 152; walls H+t = 82 tall
  assert.equal(panel(d, "base-bottom").width, 202)
  assert.equal(panel(d, "base-bottom").height, 152)
  assert.equal(panel(d, "base-front").width, 202)
  assert.equal(panel(d, "base-front").height, 82)
  assert.equal(panel(d, "base-left").width, 82)
  assert.equal(panel(d, "base-left").height, 152)
  // lid: inner = L + 2t + 2×clearance(1) = 206; top = inner + t = 208 x 158
  assert.equal(panel(d, "lid-top").width, 208)
  assert.equal(panel(d, "lid-top").height, 158)
  // lid depth = min(30, max(12, 0.3×80)) = 24; skirt wall = 24 + t = 26
  assert.equal(panel(d, "lid-front").width, 208)
  assert.equal(panel(d, "lid-front").height, 26)
  assert.equal(panel(d, "lid-left").width, 26)
  assert.equal(panel(d, "lid-left").height, 158)
  assert.equal(d.panels.length, 10)
  assert.equal(d.folds.length, 8)
  // two separate pieces → two silhouette loops
  assert.equal(loops(d).length, 2)
  // blank: width = base cross (202 + 2×82) + gap 10 + lid cross (208 + 2×26);
  // height = base cross 152 + 2×82 = 316 (lid cross is shorter)
  assert.equal(d.blankWidth, 636)
  assert.equal(d.blankHeight, 316)
})

test("panel scheme: complete, derived, and matching the plan tables", () => {
  const sixFaces = ["top", "bottom", "front", "back", "left", "right"]
  for (const id of Object.keys(PHASE1_CATALOGUE)) {
    const d = generateCatalogueDieline(id)
    const scheme = panelScheme(d)
    // every panel classified exactly once
    assert.equal(scheme.length, d.panels.length, `${id}: one entry per panel`)
    assert.deepEqual(
      scheme.map((e) => e.panelId).sort(),
      d.panels.map((p) => p.id).sort(),
      `${id}: same panel id set`,
    )
    // region equals the panel's actual bounds
    for (const e of scheme) {
      const p = panel(d, e.panelId)
      assert.equal(e.region.width, p.width, `${id}/${e.panelId}: region width`)
      assert.equal(e.region.height, p.height, `${id}/${e.panelId}: region height`)
    }
    // all six faces are covered by every Phase-1 family
    for (const f of sixFaces) assert.ok(scheme.some((e) => e.face === f), `${id}: face ${f} covered`)
    // Phase-1 plan tables specify mirror none throughout
    assert.ok(scheme.every((e) => e.mirror === "none"), `${id}: mirror none`)
  }
  // reference classifications from the plan tables
  const byId = (id: string) => {
    const d = generateCatalogueDieline(id)
    return new Map(panelScheme(d).map((e) => [e.panelId, e]))
  }
  const mailer = byId("mailer_box")
  assert.deepEqual([mailer.get("lid")!.face, mailer.get("lid")!.panelType, mailer.get("lid")!.rotation], ["top", "lid", 180])
  assert.deepEqual([mailer.get("side-wall-r")!.face, mailer.get("side-wall-r")!.panelType, mailer.get("side-wall-r")!.rotation], ["right", "side", 270])
  const rsc = byId("shipping_box")
  assert.deepEqual([rsc.get("glue")!.face, rsc.get("glue")!.panelType], ["none", "flap"])
  assert.equal(rsc.get("panel-l2-flap-top")!.rotation, 180)
  const tuck = byId("folding_carton")
  assert.deepEqual([tuck.get("tuck-bottom")!.face, tuck.get("tuck-bottom")!.panelType], ["bottom", "lid"])
  const rigid = byId("rigid_box")
  assert.deepEqual([rigid.get("lid-top")!.face, rigid.get("lid-top")!.panelType, rigid.get("lid-top")!.rotation], ["top", "lid", 0])
  assert.deepEqual([rigid.get("base-left")!.face, rigid.get("base-left")!.panelType, rigid.get("base-left")!.rotation], ["left", "side", 90])
})

test("edge cases: scope and dimension validation in the library layer", () => {
  // a real catalogue product still outside the library scope
  // (envelope — its family is gated on Q2/Q3; updated in Phase 3,
  // where snap_lock_box was adopted and this example moved)
  assert.throws(() => generateCatalogueDieline("envelope"), /not in the dieline library scope/)
  // an unknown id likewise
  assert.throws(() => generateCatalogueDieline("no_such_product"), /not in the dieline library scope/)
  // zero and negative dimensions are rejected by THIS layer
  assert.throws(() => generateCatalogueDieline("mailer_box", { length: 0 }), RangeError)
  assert.throws(() => generateCatalogueDieline("mailer_box", { length: 0 }), /length must be a positive dimension in mm \(got 0\)/)
  assert.throws(() => generateCatalogueDieline("shipping_box", { width: -10 }), /width must be a positive dimension in mm \(got -10\)/)
  assert.throws(() => generateCatalogueDieline("rigid_box", { height: 0 }), /height must be a positive dimension in mm \(got 0\)/)
  // the scheme refuses a dieline type with no classification
  // table (pouch — its family is gated on Q7; updated in Phase 3,
  // where snaplock gained a table and this example moved)
  const pouch = generateDieline("pouch", { length: 150, width: 80, height: 220, thickness: 1 })
  assert.throws(() => panelScheme(pouch), /panel scheme has no classification table/)
})
