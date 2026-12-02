// T157 Phase 4 — catalogue dieline library: Part B (labels_sheet
// adoption under the flat generator's contract). DRAFT / LOCAL.
//
// Every expected number below is computed BY HAND from the
// catalogue dimensions and the flat generator's DOCUMENTED
// contract (flat.ts header): the construction is one flat
// rectangle; the catalogue row maps as length = catalogue
// length, width = catalogue height, height = thickness =
// catalogue width. Nothing is a snapshot of the output.
//
// Basis for the adoption (T157-P4-REPORT.md, Part B): flat.ts
// header, verbatim — "This is the construction shared by the
// nine catalogue products whose geometry is one flat rectangle
// (T12 Step 1 coverage): tissue paper, packing paper, label
// sheets, rectangle and square labels, business cards, loyalty
// cards, thank-you cards and menu cards." The SHEET form is
// named; the roll labels stay gated under Q11 and are still
// rejected (asserted in the Phase-3 test file).

import { test } from "node:test"
import assert from "node:assert/strict"
import { generateCatalogueDieline, PHASE4_CATALOGUE, CATALOGUE_ENTRIES } from "../lib/dieline-gen/library.ts"
import { panelScheme } from "../lib/dieline-gen/panel-scheme.ts"
import { checkDieline } from "../lib/dieline-gen/index.ts"
import { silhouetteLoops } from "../lib/dieline-gen/geometry.ts"
import { CATALOGUE_PRODUCTS } from "../../shared/catalog/products.ts"

test("labels_sheet: adopted under the flat contract, in PHASE4_CATALOGUE only", () => {
  assert.deepEqual(Object.keys(PHASE4_CATALOGUE), ["labels_sheet"])
  const entry = PHASE4_CATALOGUE.labels_sheet
  assert.equal(entry.type, "flat")
  // the catalogue row as written (shared/catalog/products.ts):
  // 297 x 1 x 210 — recorded verbatim in `dimensions`…
  assert.deepEqual(entry.dimensions, { length: 297, width: 1, height: 210 })
  // …and mapped by the flat spec contract into `spec`:
  // length = catalogue length, width = catalogue height,
  // height = thickness = catalogue width (1 mm).
  assert.deepEqual(entry.spec, { length: 297, width: 210, height: 1, thickness: 1 })
  const row = CATALOGUE_PRODUCTS.find((p) => p.id === "labels_sheet")
  assert.ok(row, "labels_sheet exists in the catalogue")
  assert.deepEqual(row.defaultDimensions, { length: 297, width: 1, height: 210 })
})

test("labels_sheet: hand-computed output — one sheet panel 297 x 210, no folds, no features", () => {
  const d = generateCatalogueDieline("labels_sheet")
  assert.equal(d.type, "flat")
  assert.equal(d.panels.length, 1)
  const sheet = d.panels[0]
  assert.equal(sheet.id, "sheet")
  assert.equal(sheet.width, 297)
  assert.equal(sheet.height, 210)
  assert.equal(d.blankWidth, 297)
  assert.equal(d.blankHeight, 210)
  assert.equal(d.folds.length, 0)
  assert.equal(d.features.length, 0)
  assert.equal(silhouetteLoops(d.panels.map((p) => p.polygon)).length, 1)
})

test("labels_sheet: checkDieline clean and panel scheme classifies the sheet", () => {
  const d = generateCatalogueDieline("labels_sheet")
  const report = checkDieline(d)
  assert.equal(report.ok, true)
  assert.deepEqual(report.failures, [])
  assert.deepEqual(report.overlaps, [])
  assert.deepEqual(report.foldedInternal, { length: 297, width: 210, height: 1 })
  const scheme = panelScheme(d)
  assert.equal(scheme.length, 1)
  assert.deepEqual(
    scheme.map((e) => [e.panelId, e.face, e.panelType, e.rotation, e.mirror]),
    [["sheet", "front", "wall", 0, "none"]],
  )
  assert.deepEqual(scheme[0].region, { x: 0, y: 0, width: 297, height: 210 })
})

test("coverage after Phase 4: 31 of 55 catalogue products", () => {
  assert.equal(CATALOGUE_PRODUCTS.length, 55)
  assert.equal(Object.keys(CATALOGUE_ENTRIES).length, 31)
  // the roll labels stay gated (Q11) — only the sheet form moved
  for (const id of ["rectangle_label", "circle_label", "square_label"]) {
    assert.throws(() => generateCatalogueDieline(id), /not in the dieline library scope/, id)
  }
})
