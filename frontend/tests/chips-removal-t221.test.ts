/**
 * T221m — remove the category chips; the product select stays
 * the only product chooser (reviewer decision on the T215m
 * editor study's Q1: YES).
 *
 * What the chips actually were (measured on the base, ebf96f9a):
 * a LOCAL category filter in EditorRightSidebar. A useState
 * ("all" by default) held the chosen category; the Select's
 * items were CATALOGUE_PRODUCTS filtered by it
 * (filteredProducts). Clicking a chip changed ONLY that filter
 * — it never changed the product. Every product change, with or
 * without a chip click first, went through the Select's
 * onValueChange={changeProduct}. The "all" chip (the default)
 * already exposed the full 55-product list, so removing the
 * filter leaves the select showing exactly the union of every
 * list any chip could show. No state the select lacks is lost:
 * the filter state never entered the store, the config, or
 * changeProduct (leg 4 pins that independence on the handler's
 * own source).
 *
 * Leg kinds, labelled honestly:
 * - ABSENCE legs (1-2) fail on the base: the chips row, its
 *   state, and its filter are present there.
 * - REACHABILITY leg (3) runs the REAL catalogue data module:
 *   the union of the base's per-chip lists is computed from
 *   CATALOGUE_PRODUCTS/CATALOGUE_CATEGORIES themselves and must
 *   equal the full product set; the source half pins that the
 *   select now renders that full set directly (it fails on the
 *   base, where the items come from filteredProducts).
 * - PARITY leg (4) is a guard — it passes on the base by
 *   design, because it pins the construction that makes the
 *   chip path and the select path produce the same end state:
 *   one shared selection handler that never reads the filter.
 *   The browser rig's before/after end-state comparison is the
 *   behavioural half of this proof (see the T221m report).
 * - GUARD legs (5-6) pass on the base by design: the T220m
 *   header total wiring and the T216m accordion defaults/order
 *   are pre-existing behaviour this change must not disturb.
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"
import {
  CATALOGUE_PRODUCTS,
  CATALOGUE_CATEGORIES,
} from "../../shared/catalog/products.ts"

const here = dirname(fileURLToPath(import.meta.url))
const read = (rel: string) => readFileSync(join(here, "..", rel), "utf8")

const sidebar = read("components/editor/layout/EditorRightSidebar.tsx")
const header = read("components/editor/layout/EditorHeader.tsx")

/** The product Select block inside renderProductBlock. */
const selectBlock = (() => {
  const start = sidebar.indexOf('aria-label="Product type"')
  assert.ok(start >= 0, "the product select exists")
  const blockStart = sidebar.lastIndexOf("<Select", start)
  const end = sidebar.indexOf("</Select>", start)
  return sidebar.slice(blockStart, end)
})()

test("1: the category chips row is gone from the sidebar", () => {
  assert.ok(!sidebar.includes("Category Filter"), "no Category Filter block remains")
  assert.ok(!sidebar.includes("productCategory"), "no productCategory state remains")
  assert.ok(!sidebar.includes("setProductCategory"), "no chip click handler remains")
  assert.ok(!sidebar.includes("CATALOGUE_CATEGORIES"), "the sidebar no longer reads the category list for chips")
  assert.ok(!sidebar.includes("catalogueCategoryLabel"), "the sidebar no longer renders chip labels")
})

test("2: the category filter variable is gone; nothing narrows the select's list", () => {
  assert.ok(!sidebar.includes("filteredProducts"), "filteredProducts is removed")
})

test("3: every product any chip could reach is reachable through the select (full set, set equality)", () => {
  // Data half — the base's reachability, computed from the real
  // catalogue: each chip's list is the category filter applied
  // to CATALOGUE_PRODUCTS; "all" is the default chip.
  const allIds = CATALOGUE_PRODUCTS.map((p) => p.id)
  assert.equal(allIds.length, 55, "the catalogue carries 55 products")
  const chipUnion = new Set<string>()
  for (const slug of ["all", ...CATALOGUE_CATEGORIES.map((c) => c.slug)]) {
    for (const p of CATALOGUE_PRODUCTS) {
      if (slug === "all" || p.category === slug) chipUnion.add(p.id)
    }
  }
  assert.deepEqual(
    [...chipUnion].sort(),
    [...allIds].sort(),
    "the union of every chip's list is exactly the full product set",
  )
  // Source half — after the change the select renders that full
  // set directly, with no filter between the catalogue and the
  // items.
  assert.ok(
    selectBlock.includes("CATALOGUE_PRODUCTS.map((product)"),
    "the select items map the full catalogue directly",
  )
})

test("4: parity guard — the one selection handler never reads the category filter", () => {
  const start = sidebar.indexOf("const changeProduct")
  const end = sidebar.indexOf("// Layer Properties Panel")
  assert.ok(start >= 0 && end > start, "changeProduct is located")
  const handler = sidebar.slice(start, end)
  assert.ok(!handler.includes("productCategory"), "changeProduct ignores the chip state")
  assert.ok(!handler.includes("filteredProducts"), "changeProduct ignores the filtered list")
  assert.ok(!handler.includes("CATALOGUE_CATEGORIES"), "changeProduct ignores the categories")
  assert.ok(
    sidebar.includes("onValueChange={changeProduct}"),
    "the select remains the single entry to changeProduct",
  )
})

test("5: guard — the T220m header total and the panel total are untouched", () => {
  assert.ok(header.includes('data-testid="editor-header-total"'), "header total still renders")
  assert.ok(sidebar.includes('data-testid="editor-summary-total"'), "panel footer total still renders")
})

test("6: guard — the T216m accordion defaults and section set are untouched", () => {
  assert.ok(sidebar.includes('defaultValue="dimensions"'), "Dimensions still the default open section")
  assert.ok(sidebar.includes('<AccordionItem value="product"'), "the Product Type section still exists")
  assert.ok(sidebar.includes("renderProductBlock()"), "the product block still renders inside it")
})
