// Batch T104 — fixes for T103 findings F1 and F4.
// F1: every orders-list filter chip must count ITS OWN group —
// the same grouping the list filters by — so a chip's count
// equals the number of rows shown after clicking that chip.
// F4: a cart line without productType must not crash the whole
// cart page; the line stays visible with a plain fallback label.
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { filterChipCount, ordersForFilter } from "../lib/orders/projections.ts"
import { cartLineTypeLabel } from "../lib/cart/cart-line.ts"

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8")
const order = (status: string) => ({ status }) as any

const MIXED = [
  order("pending_review"),
  order("in_production"),
  order("in_production"),
  order("shipped"),
  order("cancelled"),
]
const CHIP_KEYS = ["all", "awaiting_approval", "in_production", "shipped", "delivered", "completed", "cancelled"]

test("F1: each chip counts its own group in a mixed-status list", () => {
  assert.equal(filterChipCount(MIXED, "all"), 5)
  assert.equal(filterChipCount(MIXED, "in_production"), 2)
  assert.equal(filterChipCount(MIXED, "shipped"), 1)
  assert.equal(filterChipCount(MIXED, "cancelled"), 1)
  assert.equal(filterChipCount(MIXED, "awaiting_approval"), 0)
  assert.equal(filterChipCount(MIXED, "delivered"), 0)
  assert.equal(filterChipCount(MIXED, "completed"), 0)
})

test("F1: a chip count equals the rows the list shows for that chip (every key)", () => {
  for (const key of CHIP_KEYS) {
    assert.equal(
      filterChipCount(MIXED, key),
      ordersForFilter(MIXED, key).length,
      `chip ${key}: count must equal the filtered row count`,
    )
  }
  // A status with no chip of its own (pending_review) is counted
  // only under "all" — exactly what the list shows for it.
  assert.equal(ordersForFilter(MIXED, "all").length, 5)
})

test("F1: with zero orders every chip counts zero", () => {
  for (const key of CHIP_KEYS) assert.equal(filterChipCount([], key), 0)
})

test("F1: the orders page wires both the list and the chips to the same helpers", () => {
  const page = read("../app/(customer)/orders/page.tsx")
  assert.match(page, /ordersForFilter\(orders, filter\)/)
  assert.match(page, /filterChipCount\(orders, f\.key\)/)
  assert.doesNotMatch(page, /filter === "all" \? orders\.length/)
})

test("F4: a present productType renders uppercased, as today", () => {
  assert.equal(cartLineTypeLabel("mailer_box", "en"), "MAILER_BOX")
  assert.equal(cartLineTypeLabel("mailer_box", "ar"), "MAILER_BOX")
})

test("F4: a missing productType gets the plain fallback label, both languages", () => {
  assert.equal(cartLineTypeLabel(undefined, "en"), "Custom item")
  assert.equal(cartLineTypeLabel(null, "en"), "Custom item")
  assert.equal(cartLineTypeLabel("", "en"), "Custom item")
  assert.equal(cartLineTypeLabel(undefined, "ar"), "منتج مخصص ‡")
})

test("F4: the cart page renders the line label through the guard", () => {
  const page = read("../app/(shop)/cart/page.tsx")
  assert.match(page, /cartLineTypeLabel\(item\.productType, language\)/)
  assert.doesNotMatch(page, /item\.productType\.toUpperCase\(\)/)
})
