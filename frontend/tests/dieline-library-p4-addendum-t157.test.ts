// T157 Phase 4 ADDENDUM — regression tests for the independent
// Phase-3 review findings, fixed in the library layer
// (frontend/lib/dieline-gen/library.ts). DRAFT / LOCAL.
//
// Item 1: prototype-key ids raise the unsupported-id error,
//         not a TypeError.
// Item 2: tube diameter overrides must stay consistent.
// Item 3: the flat/bag override contract (spec fields; height
//         coupled to thickness) — documented, validated here.
// Item 4: tube and carrier thickness has no geometric effect
//         (stated in code comments; proven behaviourally here).
// Item 5: library membership never changes catalogue
//         readiness — the flags are pinned, and generation
//         does not mutate the catalogue.
//
// Expected numbers are hand-computed from the documented
// formulae (tube wrap = pi x diameter + seam tab 10).

import { test } from "node:test"
import assert from "node:assert/strict"
import { generateCatalogueDieline, CATALOGUE_ENTRIES } from "../lib/dieline-gen/library.ts"
import { CATALOGUE_PRODUCTS } from "../../shared/catalog/products.ts"
import type { Dieline } from "../lib/dieline-gen/types.ts"

const geometry = (d: Dieline) =>
  JSON.stringify({ panels: d.panels, folds: d.folds, features: d.features, blankWidth: d.blankWidth, blankHeight: d.blankHeight })

// ---------- item 1: prototype-key ids ----------

test("addendum-1: prototype-key ids get the unsupported-id error, never a TypeError", () => {
  for (const id of ["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf", "prototype"]) {
    assert.throws(
      () => generateCatalogueDieline(id),
      (e: unknown) => {
        assert.ok(e instanceof Error, `${id}: an Error`)
        assert.ok(!(e instanceof TypeError), `${id}: NOT a TypeError (got: ${(e as Error).message})`)
        assert.match((e as Error).message, /not in the dieline library scope/, `${id}: the scope error`)
        return true
      },
      id,
    )
  }
  // ordinary unknown ids behave exactly as before
  assert.throws(() => generateCatalogueDieline("no_such_product"), /not in the dieline library scope/)
})

// ---------- item 2: tube diameter consistency ----------

test("addendum-2: tube overrides must keep length and width equal (both carry the diameter)", () => {
  for (const id of ["tube", "tube_metal_lid"]) {
    assert.throws(() => generateCatalogueDieline(id, { length: 100 }), /both carry the diameter/, `${id} length-only`)
    assert.throws(() => generateCatalogueDieline(id, { width: 120 }), /both carry the diameter/, `${id} width-only`)
  }
  // a consistent diameter override works: wrap = pi * 100,
  // blank = wrap + seam tab 10 (the entry's seamOverlap option)
  const d = generateCatalogueDieline("tube", { length: 100, width: 100 })
  const wrap = d.panels.find((p) => p.id === "wrap")
  assert.ok(wrap)
  assert.ok(Math.abs(wrap.width - Math.PI * 100) < 1e-9, `wrap width ${wrap.width}`)
  assert.ok(Math.abs(d.blankWidth - (Math.PI * 100 + 10)) < 1e-9, `blank width ${d.blankWidth}`)
  assert.equal(d.blankHeight, 200)
  // and the un-overridden default is untouched
  const base = generateCatalogueDieline("tube")
  assert.ok(Math.abs(base.blankWidth - (Math.PI * 80 + 10)) < 1e-9)
})

// ---------- item 3: flat/bag override contract ----------

test("addendum-3: flat/bag height and thickness are coupled — changed together or rejected precisely", () => {
  // thickness-only and height-only changes are rejected by THIS
  // layer, with the contract named in the message
  for (const [id, overrides] of [
    ["tissue_paper", { thickness: 2 }],
    ["tissue_paper", { height: 2 }],
    ["labels_sheet", { thickness: 0.5 }],
    ["paper_mailer_bag", { height: 8 }],
    ["frosted_ziplock_bag", { thickness: 3 }],
  ] as const) {
    assert.throws(
      () => generateCatalogueDieline(id, overrides),
      /change height and thickness together, to the same value/,
      `${id} ${JSON.stringify(overrides)}`,
    )
  }
  // changed together: accepted, geometry follows the plan dims
  const flat = generateCatalogueDieline("tissue_paper", { height: 2, thickness: 2 })
  assert.equal(flat.spec.height, 2)
  assert.equal(flat.spec.thickness, 2)
  assert.equal(flat.blankWidth, 500)
  assert.equal(flat.blankHeight, 750)
  const bag = generateCatalogueDieline("paper_mailer_bag", { height: 8, thickness: 8 })
  assert.equal(bag.spec.height, 8)
  assert.equal(bag.spec.thickness, 8)
})

test("addendum-3b: documented spec-field semantics — flat width override is the plan height (contract unchanged)", () => {
  // The override contract is SPEC fields (see CatalogueOverrides):
  // for a flat entry, `width` is the sheet's plan height, NOT the
  // catalogue row's width field (which is the 1 mm thickness).
  // This behaviour is deliberate and documented; this test pins
  // it so it cannot drift silently.
  const d = generateCatalogueDieline("tissue_paper", { width: 600 })
  assert.equal(d.blankWidth, 500)
  assert.equal(d.blankHeight, 600)
})

// ---------- item 4: thickness has no geometric effect (tube, carrier) ----------

test("addendum-4: tube and carrier geometry is identical across thickness values", () => {
  assert.equal(
    geometry(generateCatalogueDieline("tube", { thickness: 2 })),
    geometry(generateCatalogueDieline("tube", { thickness: 5 })),
  )
  assert.equal(
    geometry(generateCatalogueDieline("tube_metal_lid", { thickness: 0.5 })),
    geometry(generateCatalogueDieline("tube_metal_lid", { thickness: 5 })),
  )
  assert.equal(
    geometry(generateCatalogueDieline("paper_bag", { thickness: 0.5 })),
    geometry(generateCatalogueDieline("paper_bag", { thickness: 3 })),
  )
})

// ---------- item 5: readiness is never implied or changed ----------

// The catalogue's own readiness.dieline values for the covered
// products, pinned independently of the library: the five
// Phase-1 products are "supported" in the catalogue itself;
// every later-covered product is "deferred" and stays that way.
const EXPECTED_READINESS: Record<string, string> = {
  mailer_box: "supported",
  shipping_box: "supported",
  pizza_box: "supported",
  folding_carton: "supported",
  rigid_box: "supported",
}

test("addendum-5: library membership does not imply or change a supported production dieline", () => {
  const before = JSON.stringify(CATALOGUE_PRODUCTS)
  for (const id of Object.keys(CATALOGUE_ENTRIES)) {
    const row = CATALOGUE_PRODUCTS.find((p) => p.id === id)
    assert.ok(row, `${id} exists in the catalogue`)
    assert.equal(
      row.readiness.dieline,
      EXPECTED_READINESS[id] ?? "deferred",
      `${id}: readiness.dieline stays "${EXPECTED_READINESS[id] ?? "deferred"}" — library coverage is DRAFT mapping, not production readiness`,
    )
    generateCatalogueDieline(id) // generating must not mutate anything
  }
  assert.equal(JSON.stringify(CATALOGUE_PRODUCTS), before, "the catalogue is byte-identical after generating every covered product")
})
