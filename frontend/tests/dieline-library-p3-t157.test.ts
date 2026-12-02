// T157 Phase 3 — catalogue dieline library: the ungated
// families. DRAFT / LOCAL.
//
// Every expected number below is computed BY HAND from the
// catalogue dimensions and the generators' DOCUMENTED formulae
// (each generator's header states its formulae and its spec
// contract). Nothing is a snapshot of the output.
//
// Scope (Step-1 plan families): F1 mailer variants, F4 carton
// variants, F5 rigid variants (non-magnetic), F6 paper carrier
// bag, F7 mailer bags, F10 tubes, F12 flat sheet goods — 25
// products. Gated families stay out (see the scope test at the
// bottom): sleeve Q6, magnetic rigid Q9, sewn bags Q5, pouches
// Q7, cups Q4, envelopes Q2/Q3, roll goods Q11, accessories Q12.
//
// Thicknesses (PROPOSED, from library.ts): mailer variants t=2,
// F4 carton variants t=1, F5 rigid variants t=2, paper_bag
// t=0.5 (the repo's own carrier test value). Bag and flat
// thicknesses are the catalogue rows' own middle field, via
// those types' spec contracts. Tube t=2 (the repo's own tube
// test value). Defaults: slotGap 3 (DEFAULT_OPTIONS).
//
// Cut vs fold counting, as Phase 1: folds = d.folds.length;
// cut loops = silhouette loop count over the panel polygons;
// interior cuts = slot + vent features.

import { test } from "node:test"
import assert from "node:assert/strict"
import { generateCatalogueDieline, PHASE1_CATALOGUE, PHASE3_CATALOGUE, CATALOGUE_ENTRIES } from "../lib/dieline-gen/library.ts"
import { panelScheme } from "../lib/dieline-gen/panel-scheme.ts"
import { checkDieline } from "../lib/dieline-gen/index.ts"
import { silhouetteLoops } from "../lib/dieline-gen/geometry.ts"
import { CATALOGUE_PRODUCTS } from "../../shared/catalog/products.ts"
import type { Dieline } from "../lib/dieline-gen/types.ts"

const panel = (d: Dieline, id: string) => {
  const p = d.panels.find((x) => x.id === id)
  assert.ok(p, `panel ${id} exists`)
  return p
}
const expectPanel = (d: Dieline, id: string, w: number, h: number) => {
  const p = panel(d, id)
  assert.equal(p.width, w, `${id} width`)
  assert.equal(p.height, h, `${id} height`)
}
const loops = (d: Dieline) => silhouetteLoops(d.panels.map((p) => p.polygon))
const interiorCuts = (d: Dieline) => d.features.filter((f) => f.kind === "slot" || f.kind === "vent")

// ---------- catalogue integrity ----------

test("coverage: 30 of 55 catalogue products (5 Phase-1 + 25 Phase-3)", () => {
  assert.equal(CATALOGUE_PRODUCTS.length, 55)
  assert.equal(Object.keys(PHASE1_CATALOGUE).length, 5)
  assert.equal(Object.keys(PHASE3_CATALOGUE).length, 25)
  // Phase-4 edit (flagged, T157-P4): the merged total is now 31 —
  // Phase 4 Part B adopted labels_sheet (PHASE4_CATALOGUE). This
  // phase's own counts above (5 + 25) are unchanged.
  assert.equal(Object.keys(CATALOGUE_ENTRIES).length, 31)
  // every entry is a real catalogue product, and its recorded
  // dimensions are exactly the catalogue row's defaultDimensions
  for (const [id, entry] of Object.entries(CATALOGUE_ENTRIES)) {
    const row = CATALOGUE_PRODUCTS.find((p) => p.id === id)
    assert.ok(row, `${id} exists in the catalogue`)
    assert.deepEqual(entry.dimensions, row.defaultDimensions, `${id}: dimensions = catalogue row`)
  }
})

test("every Phase-3 output passes the repo's own checkDieline, folded size exact", () => {
  const folded: Record<string, { length: number; width: number; height: number }> = {
    ecommerce_mailer_box: { length: 265, width: 195, height: 60 },
    christmas_gift_box: { length: 265, width: 195, height: 60 },
    snap_lock_box: { length: 150, width: 100, height: 200 },
    bottle_box: { length: 80, width: 80, height: 300 },
    auto_bottom_box: { length: 100, width: 100, height: 350 },
    pillow_box: { length: 150, width: 100, height: 40 },
    rigid_jewellery_box: { length: 100, width: 100, height: 50 },
    rigid_cosmetic_box: { length: 200, width: 150, height: 60 },
    rigid_wine_box: { length: 120, width: 120, height: 350 },
    rigid_flower_box: { length: 250, width: 250, height: 150 },
    rigid_shirt_box: { length: 400, width: 300, height: 50 },
    gift_box: { length: 250, width: 200, height: 100 },
    paper_bag: { length: 250, width: 100, height: 300 },
    // flat-pattern contracts: folded size is reported in spec
    // terms (bag: length = bag width, width = bag length,
    // height = nominal thickness; flat: the sheet itself)
    paper_mailer_bag: { length: 300, width: 400, height: 10 },
    poly_mailer_bag: { length: 300, width: 400, height: 5 },
    bio_poly_mailer_bag: { length: 300, width: 400, height: 5 },
    frosted_ziplock_bag: { length: 200, width: 300, height: 5 },
    tube: { length: 80, width: 80, height: 200 },
    tube_metal_lid: { length: 80, width: 80, height: 200 },
    tissue_paper: { length: 500, width: 750, height: 1 },
    packing_paper: { length: 500, width: 700, height: 1 },
    business_card: { length: 85, width: 55, height: 1 },
    loyalty_card: { length: 85, width: 55, height: 1 },
    thank_you_card: { length: 100, width: 150, height: 1 },
    menu_card: { length: 210, width: 297, height: 1 },
  }
  for (const id of Object.keys(PHASE3_CATALOGUE)) {
    const d = generateCatalogueDieline(id)
    const r = checkDieline(d)
    assert.deepEqual(r.failures, [], `${id}: checkDieline failures`)
    assert.equal(r.overlaps.length, 0, `${id}: overlaps`)
    assert.deepEqual(r.foldedInternal, folded[id], `${id}: folded internal`)
  }
})

// ---------- F1 mailer variants ----------

test("ecommerce_mailer_box + christmas_gift_box: the mailer_box construction, current values", () => {
  for (const id of ["ecommerce_mailer_box", "christmas_gift_box"]) {
    const d = generateCatalogueDieline(id)
    // identical dims/formulae to mailer_box (265x195x60, t=2):
    // bottom (L+t)x(W+t) = 267x197; tuck = H − t − 2 = 56 deep
    // (Phase-2 state: plan values NOT passed, Q-P2-1/Q-P2-2)
    expectPanel(d, "bottom", 267, 197)
    expectPanel(d, "tuck", 261, 56)
    expectPanel(d, "dust-back-l", 95.5, 62)
    assert.equal(d.panels.length, 13, id)
    assert.equal(d.folds.length, 12, id)
    assert.equal(d.blankWidth, 505, id)
    assert.equal(d.blankHeight, 574, id)
  }
})

// ---------- F4 carton variants ----------

test("snap_lock_box 150x100x200 t=1: hand-computed panel sizes", () => {
  const d = generateCatalogueDieline("snap_lock_box")
  // span = W + t = 101; tube widths L + t = 151, W + t = 101; tube height H + t = 201
  expectPanel(d, "front", 151, 201)
  expectPanel(d, "side-r", 101, 201)
  // glue = min(15, span/2) = 15
  expectPanel(d, "glue", 15, 201)
  // top tuck: closure width = 151 − slotGap 3 = 148; total = span 101 + tongue 25 = 126
  expectPanel(d, "tuck-top", 148, 126)
  // dust: width 101 − 3 = 98, length span/2 − 1 = 49.5
  expectPanel(d, "dust-top-side-l", 98, 49.5)
  // snap-lock bottom: main depth = span − t − 2 = 98; tab flap total
  // = body (span/2 + 6 = 56.5) + tab 10 = 66.5
  expectPanel(d, "main-front", 148, 98)
  expectPanel(d, "main-back", 148, 98)
  expectPanel(d, "tabflap-side-r", 98, 66.5)
  assert.equal(d.panels.length, 12)
  assert.equal(d.folds.length, 12)
  // features: 2 slits (interior cuts) + 2 tabs
  assert.equal(d.features.length, 4)
  assert.equal(interiorCuts(d).length, 2)
  assert.equal(loops(d).length, 1)
  // blank: width = 15 + 151 + 101 + 151 + 101; height = 126 + 201 + 98
  assert.equal(d.blankWidth, 519)
  assert.equal(d.blankHeight, 425)
})

test("bottle_box 80x80x300 t=1: snap-lock at a tall aspect", () => {
  const d = generateCatalogueDieline("bottle_box")
  // span = 81; every tube panel 81 wide, 301 tall
  expectPanel(d, "front", 81, 301)
  expectPanel(d, "glue", 15, 301) // min(15, 81/2) = 15
  // tuck: closure 81 − 3 = 78; total = 81 + 25 = 106
  expectPanel(d, "tuck-top", 78, 106)
  // dust length = 81/2 − 1 = 39.5; main depth = 81 − 1 − 2 = 78;
  // tab flap total = 81/2 + 6 + 10 = 56.5
  expectPanel(d, "dust-top-side-l", 78, 39.5)
  expectPanel(d, "main-front", 78, 78)
  expectPanel(d, "tabflap-side-l", 78, 56.5)
  assert.equal(d.panels.length, 12)
  assert.equal(d.folds.length, 12)
  // blank: width = 15 + 4 x 81; height = 106 + 301 + 78
  assert.equal(d.blankWidth, 339)
  assert.equal(d.blankHeight, 485)
})

test("auto_bottom_box 100x100x350 t=1: hand-computed panel sizes", () => {
  const d = generateCatalogueDieline("auto_bottom_box")
  // span = 101; tube 101 wide, 351 tall; glue = min(15, 50.5) = 15
  expectPanel(d, "front", 101, 351)
  expectPanel(d, "glue", 15, 351)
  // top tuck as the tuck-end's: closure 101 − 3 = 98, total 101 + 25 = 126
  expectPanel(d, "tuck-top", 98, 126)
  expectPanel(d, "dust-top-side-r", 98, 49.5)
  // crash-lock bottom: main depth = span/2 + 4 = 54.5; side depth = span/2 − 1 = 49.5
  expectPanel(d, "bottom-main-front", 98, 54.5)
  expectPanel(d, "bottom-main-back", 98, 54.5)
  expectPanel(d, "bottom-side-side-l", 98, 49.5)
  assert.equal(d.panels.length, 12)
  // folds: 4 tube + 1 tuck hinge + 1 tongue crease + 2 dust
  // + 4 bottom hinges + 4 diagonal scores = 16
  assert.equal(d.folds.length, 16)
  assert.equal(d.features.length, 0)
  assert.equal(loops(d).length, 1)
  // blank: width = 15 + 4 x 101; height = 126 + 351 + 54.5
  assert.equal(d.blankWidth, 419)
  assert.equal(d.blankHeight, 531.5)
})

test("pillow_box 150x100x40 t=1: hand-computed panel sizes", () => {
  const d = generateCatalogueDieline("pillow_box")
  // endFlap = H + t = 41; blank length = L + 2 x 41 = 232;
  // wrap segments W + t = 101 (faces) and H + t = 41 (sides);
  // glue = min(15, 41/2) = 15
  expectPanel(d, "glue", 15, 232)
  expectPanel(d, "face-a", 101, 232)
  expectPanel(d, "side-a", 41, 232)
  expectPanel(d, "face-b", 101, 232)
  assert.equal(d.panels.length, 5)
  // folds: 4 vertical + curved scores 4 segments x 2 ends x 4 = 32
  assert.equal(d.folds.length, 36)
  assert.equal(d.features.length, 0)
  assert.equal(loops(d).length, 1)
  // blank: width = 15 + 101 + 41 + 101 + 41; height = 232
  assert.equal(d.blankWidth, 299)
  assert.equal(d.blankHeight, 232)
})

// ---------- F5 rigid variants ----------

test("rigid variants: hand-computed base + lid sizes per product", () => {
  // [id, base bottom, base front height, lid top, lid skirt height, blank]
  // base bottom = (L+t)x(W+t); walls H + t; lid inner = L + 2t + 2
  // (clearance 1/side) -> lid top = inner + t; lid depth =
  // min(30, max(12, 0.3H)); skirt = depth + t; blank width =
  // base cross + gap 10 + lid cross; blank height = the taller cross
  const cases: [string, [number, number], number, [number, number], number, [number, number]][] = [
    ["rigid_jewellery_box", [102, 102], 52, [108, 108], 17, [358, 206]], // depth 15
    ["rigid_cosmetic_box", [202, 152], 62, [208, 158], 20, [584, 276]], // depth 18
    ["rigid_wine_box", [122, 122], 352, [128, 128], 32, [1028, 826]], // depth 30
    ["rigid_flower_box", [252, 252], 152, [258, 258], 32, [888, 556]], // depth 30
    ["rigid_shirt_box", [402, 302], 52, [408, 308], 17, [958, 406]], // depth 15
    ["gift_box", [252, 202], 102, [258, 208], 32, [788, 406]], // depth 30
  ]
  for (const [id, bottom, frontH, lidTop, skirtH, blank] of cases) {
    const d = generateCatalogueDieline(id)
    expectPanel(d, "base-bottom", bottom[0], bottom[1])
    assert.equal(panel(d, "base-front").height, frontH, `${id} base front height`)
    expectPanel(d, "lid-top", lidTop[0], lidTop[1])
    assert.equal(panel(d, "lid-front").height, skirtH, `${id} lid skirt height`)
    assert.equal(d.panels.length, 10, id)
    assert.equal(d.folds.length, 8, id)
    assert.equal(loops(d).length, 2, `${id}: two pieces`)
    assert.equal(d.blankWidth, blank[0], `${id} blank width`)
    assert.equal(d.blankHeight, blank[1], `${id} blank height`)
  }
})

// ---------- F6 carrier bag ----------

test("paper_bag 250x100x300 t=0.5: hand-computed pattern sizes", () => {
  const d = generateCatalogueDieline("paper_bag")
  // tube row: gusset W=100, front L=250, gusset, back — all H=300 tall
  expectPanel(d, "gusset-l", 100, 300)
  expectPanel(d, "front", 250, 300)
  expectPanel(d, "gusset-r", 100, 300)
  expectPanel(d, "back", 250, 300)
  assert.equal(d.panels.length, 4)
  // folds: 3 row joints + 2 gusset centre creases
  assert.equal(d.folds.length, 5)
  // features: 1 bottom seal (full row width x sealWidth 10, centred
  // at H − 5 = 295) + 2 handle slots (100 x 25, centred at
  // handleInset 20 + 25/2 = 32.5)
  assert.equal(d.features.length, 3)
  const seal = d.features.find((f) => f.kind === "seal")!
  assert.deepEqual([seal.w, seal.h, seal.at.y], [700, 10, 295])
  const slots = d.features.filter((f) => f.kind === "slot")
  assert.equal(slots.length, 2)
  assert.deepEqual([slots[0].w, slots[0].h, slots[0].at.y], [100, 25, 32.5])
  assert.equal(interiorCuts(d).length, 2)
  assert.equal(loops(d).length, 1)
  // blank: width = 2 x 250 + 2 x 100; height = 300
  assert.equal(d.blankWidth, 700)
  assert.equal(d.blankHeight, 300)
})

// ---------- F7 mailer bags ----------

test("mailer bags (paper/poly/bio): peel-flap layout at catalogue sizes", () => {
  // spec contract: length = cat L 300, width = cat H 400 (bag
  // length), height = thickness = cat middle field
  for (const [id, t] of [["paper_mailer_bag", 10], ["poly_mailer_bag", 5], ["bio_poly_mailer_bag", 5]] as const) {
    const d = generateCatalogueDieline(id)
    // flapHeight default 40 (plan PROPOSED peel flap); back/front 300 x 400
    expectPanel(d, "flap", 300, 40)
    expectPanel(d, "back", 300, 400)
    expectPanel(d, "front", 300, 400)
    assert.equal(d.panels.length, 3, id)
    assert.equal(d.folds.length, 2, id)
    // features: 2 side seals + 1 flap adhesive strip, all seals
    assert.equal(d.features.length, 3, id)
    assert.ok(d.features.every((f) => f.kind === "seal"), id)
    assert.equal(d.spec.thickness, t, id)
    assert.equal(loops(d).length, 1, id)
    // blank: width 300; height = flap 40 + 2 x 400
    assert.equal(d.blankWidth, 300, id)
    assert.equal(d.blankHeight, 840, id)
  }
})

test("frosted_ziplock_bag: zip layout, no flap", () => {
  const d = generateCatalogueDieline("frosted_ziplock_bag")
  // spec 200 x 300, t = 5; flapHeight 0 -> back + front only
  expectPanel(d, "back", 200, 300)
  expectPanel(d, "front", 200, 300)
  assert.equal(d.panels.length, 2)
  assert.equal(d.folds.length, 1) // the bottom fold only
  // features: 2 side seals + 2 top seals + 2 zip strips
  assert.equal(d.features.length, 6)
  const zips = d.features.filter((f) => f.kind === "zip")
  assert.equal(zips.length, 2)
  // first zip: centred x = 100; y = sealWidth 10 + zip 15/2 = 17.5;
  // width = L − 2 x sealWidth = 180
  assert.deepEqual([zips[0].at.x, zips[0].at.y, zips[0].w], [100, 17.5, 180])
  assert.equal(d.blankWidth, 200)
  assert.equal(d.blankHeight, 600) // 2 x 300, no flap
})

// ---------- F10 tubes ----------

test("tube + tube_metal_lid: wrap = pi x diameter, tab = plan PROPOSED overlap 10", () => {
  for (const id of ["tube", "tube_metal_lid"]) {
    const d = generateCatalogueDieline(id)
    const wrap = panel(d, "wrap")
    // wrap width = pi x D (stated pi relationship), height = 200
    assert.ok(Math.abs(wrap.width - Math.PI * 80) < 1e-9, `${id} wrap width`)
    assert.equal(wrap.height, 200, id)
    // seam tab: seamOverlap 10 (plan PROPOSED, applied) x 200
    expectPanel(d, "tab", 10, 200)
    assert.equal(d.panels.length, 2, id)
    assert.equal(d.folds.length, 1, id)
    assert.ok(Math.abs(d.blankWidth - (Math.PI * 80 + 10)) < 1e-9, `${id} blank width`)
    assert.equal(d.blankHeight, 200, id)
  }
})

// ---------- F12 flat sheet goods ----------

test("flat sheet goods: one sheet panel at the catalogue plan size", () => {
  // spec contract: length = cat L, width = cat H (plan height),
  // height = thickness = cat middle field (1)
  const cases: [string, number, number][] = [
    ["tissue_paper", 500, 750],
    ["packing_paper", 500, 700],
    ["business_card", 85, 55],
    ["loyalty_card", 85, 55],
    ["thank_you_card", 100, 150],
    ["menu_card", 210, 297],
  ]
  for (const [id, L, W] of cases) {
    const d = generateCatalogueDieline(id)
    expectPanel(d, "sheet", L, W)
    assert.equal(d.panels.length, 1, id)
    assert.equal(d.folds.length, 0, id)
    assert.equal(d.features.length, 0, id)
    assert.equal(loops(d).length, 1, id)
    assert.equal(d.blankWidth, L, id)
    assert.equal(d.blankHeight, W, id)
  }
})

// ---------- panel scheme for the new families ----------

test("panel scheme: complete for every Phase-3 product, mirror none (Q10 open)", () => {
  for (const id of Object.keys(PHASE3_CATALOGUE)) {
    const d = generateCatalogueDieline(id)
    const scheme = panelScheme(d)
    assert.equal(scheme.length, d.panels.length, `${id}: one entry per panel`)
    assert.deepEqual(
      scheme.map((e) => e.panelId).sort(),
      d.panels.map((p) => p.id).sort(),
      `${id}: same panel id set`,
    )
    for (const e of scheme) {
      const p = panel(d, e.panelId)
      assert.equal(e.region.width, p.width, `${id}/${e.panelId}: region width`)
      assert.equal(e.region.height, p.height, `${id}/${e.panelId}: region height`)
      assert.equal(e.mirror, "none", `${id}/${e.panelId}: mirror none until Q10`)
    }
  }
  const byId = (id: string) => new Map(panelScheme(generateCatalogueDieline(id)).map((e) => [e.panelId, e]))
  const cls = (m: Map<string, { face: string; panelType: string; rotation: number }>, pid: string) => {
    const e = m.get(pid)!
    return [e.face, e.panelType, e.rotation]
  }
  // F4 interlock sets, classified by hinge panel
  const snap = byId("snap_lock_box")
  assert.deepEqual(cls(snap, "main-front"), ["bottom", "bottom", 0])
  assert.deepEqual(cls(snap, "main-back"), ["bottom", "bottom", 180])
  assert.deepEqual(cls(snap, "tabflap-side-l"), ["bottom", "flap", 90])
  const auto = byId("auto_bottom_box")
  assert.deepEqual(cls(auto, "bottom-main-back"), ["bottom", "bottom", 180])
  assert.deepEqual(cls(auto, "bottom-side-side-r"), ["bottom", "flap", 270])
  // pillow wrap segments (cross-layout convention)
  const pillow = byId("pillow_box")
  assert.deepEqual(cls(pillow, "face-b"), ["back", "wall", 180])
  assert.deepEqual(cls(pillow, "side-a"), ["right", "side", 90])
  // carrier row
  const bag = byId("paper_bag")
  assert.deepEqual(cls(bag, "gusset-l"), ["left", "side", 90])
  assert.deepEqual(cls(bag, "back"), ["back", "wall", 180])
  // mailer bag flap closes the top
  const mailerBag = byId("paper_mailer_bag")
  assert.deepEqual(cls(mailerBag, "flap"), ["top", "flap", 180])
  // tube wrap + seam tab; flat sheet
  const tubeScheme = byId("tube")
  assert.deepEqual(cls(tubeScheme, "tab"), ["none", "flap", 0])
  const flat = byId("business_card")
  assert.deepEqual(cls(flat, "sheet"), ["front", "wall", 0])
  // honest face sets where the 6-face scheme reduces (plan F7/F10/F12)
  const faces = (id: string) => [...new Set(panelScheme(generateCatalogueDieline(id)).map((e) => e.face))].sort()
  assert.deepEqual(faces("frosted_ziplock_bag"), ["back", "front"])
  assert.deepEqual(faces("tube"), ["front", "none"])
  assert.deepEqual(faces("menu_card"), ["front"])
  assert.deepEqual(faces("paper_bag"), ["back", "front", "left", "right"])
  assert.deepEqual(faces("snap_lock_box"), ["back", "bottom", "front", "left", "none", "right", "top"])
})

// ---------- scope: gated families stay out ----------

test("scope: gated and unbuilt products are still rejected precisely", () => {
  for (const id of [
    "sleeve", // Q6: own entry vs mailer add-on
    "rigid_magnetic_box", // Q9: magnet hardware in the library?
    "rigid_magnetic_cosmetic_box", // Q9
    "rigid_magnetic_wine_box", // Q9
    "cotton_bag", // Q5: sewn patterns in scope?
    "mesh_bag", // Q5
    "muslin_bag", // Q5
    "stand_up_pouch", // Q7: film geometry house vs supplier
    "doypack_valve", // Q7
    "cup", // Q4: diameter mapping unknown
    "smoothie_cup", // Q4
    "envelope", // Q2/Q3
    "corrugated_envelope", // Q2/Q3
    // Phase-4 edit (flagged, T157-P4): "labels_sheet" was removed
    // from this list — Phase 4 Part B adopted it under the flat
    // generator's contract (flat.ts names label sheets verbatim).
    // The roll labels below stay gated under Q11.
    "rectangle_label", // Q11
    "paper_tape", // Q11
    "ribbon", // Q12
    "stamp_ink_pad", // no dieline exists (Q12)
  ]) {
    assert.throws(() => generateCatalogueDieline(id), /not in the dieline library scope/, id)
  }
  // library-layer validation still fires for Phase-3 products
  assert.throws(() => generateCatalogueDieline("snap_lock_box", { length: 0 }), RangeError)
  assert.throws(() => generateCatalogueDieline("tissue_paper", { height: 0 }), /height must be a positive dimension/)
  assert.throws(() => generateCatalogueDieline("paper_bag", { width: -1 }), /width must be a positive dimension/)
})
