// T117 — the editor Arabic pass: localised Product Type
// chips, the Mockup button's Arabic label, and the Price
// panel's quote-required empty state.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { CATALOGUE_CATEGORIES } from "../../shared/catalog/products.ts"
import {
  CATALOGUE_CATEGORY_LABELS,
  catalogueCategoryLabel,
} from "../lib/editor/catalogue-category-labels.ts"

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8")

test("T117: every catalogue category chip has an Arabic label; English stays the shared name", () => {
  for (const cat of CATALOGUE_CATEGORIES) {
    const labels = CATALOGUE_CATEGORY_LABELS[cat.slug]
    assert.ok(labels, `labels exist for ${cat.slug}`)
    assert.equal(labels.en, cat.name, `EN label for ${cat.slug} is the shared catalogue name`)
    assert.notEqual(labels.ar, cat.name, `AR label for ${cat.slug} is not the English text`)
    assert.match(labels.ar, /[\u0600-\u06FF]/, `AR label for ${cat.slug} is Arabic`)
    assert.equal(catalogueCategoryLabel(cat.slug, "ar", cat.name), labels.ar)
    assert.equal(catalogueCategoryLabel(cat.slug, "en", cat.name), cat.name)
  }
  assert.equal(catalogueCategoryLabel("all", "en", "All"), "All")
  assert.equal(catalogueCategoryLabel("all", "ar", "All"), "الكل")
  assert.equal(catalogueCategoryLabel("unknown-slug", "ar", "Fallback Name"), "Fallback Name", "unknown slugs fall back to the shared name")
})

test("T117: the sidebar rendered the Product Type chips through the label helper — removed by T221m", () => {
  // Amended by T221m: the chips were removed by the reviewer's
  // Q1 decision (the product select is the only chooser), so
  // this leg now pins their absence from the sidebar. The
  // labels module itself is unchanged and stays pinned by the
  // first leg above.
  const sidebar = read("../components/editor/layout/EditorRightSidebar.tsx")
  assert.doesNotMatch(sidebar, /catalogue-category-labels/, "the sidebar no longer imports the chip labels")
  assert.doesNotMatch(sidebar, /catalogueCategoryLabel\(/, "no chip label is rendered in the sidebar")
  assert.doesNotMatch(sidebar, /\{cat\.name\}/, "no chip text is rendered in the sidebar")
})

test("T117: the Mockup button's Arabic label is fully Arabic; the English label is unchanged", () => {
  const header = read("../components/editor/layout/EditorHeader.tsx")
  assert.doesNotMatch(header, /معاينة Mockup/, "the mixed label is gone")
  assert.ok(header.includes("معاينة النموذج"), "the Arabic label uses the project's own words (معاينة + النموذج)")
  assert.ok(header.includes("Mockup Preview"), "the English label stays")
})

test("T117: the quote-required price state is a clear empty state, and the priced path is untouched", () => {
  const calc = read("../components/editor/panels/PriceCalculator.tsx")
  assert.match(calc, /These specifications require an approved quote/, "the existing quote message stays")
  assert.match(calc, /data-testid="editor-price-panel-empty"/, "the unpriced branch renders the labelled empty state")
  assert.match(calc, /editor-price-panel-total/, "the priced panel's total row is still there")
  assert.match(calc, /formatPrice\(quote\.totalPrice\)/, "a real preset quote still renders its price")
  assert.doesNotMatch(calc, /basePrice/, "no catalogue base price is dressed up as the configuration's price")
})
