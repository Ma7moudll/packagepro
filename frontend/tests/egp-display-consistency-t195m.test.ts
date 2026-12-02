/**
 * T195m — EGP display consistency (DRAFT/LOCAL).
 *
 * The customer-facing editor and store render money through ONE
 * formatter: formatMoney in lib/money.ts (amount first, Latin
 * digits, two decimals, no grouping, currency code after, wrapped
 * in a U+2066…U+2069 isolate). This test pins:
 *
 *  (1) THE NUMBERS PROOF — for representative money values, the
 *      digit sequence produced by the standard formatter is
 *      IDENTICAL to the digit sequence of every 2-decimal rendering
 *      it replaced (toFixed(2) compositions and the Intl currency
 *      formatter, in both its en-US grouping form and its ar-EG
 *      Arabic-Indic-digit form). Formatting changed; numbers did
 *      not. Arabic-Indic digits are mapped back to Latin before
 *      comparison — the standing decision is Latin digits in
 *      Arabic (ar-EG-u-nu-latn), so the digit VALUES must match.
 *
 *  (2) THE CONVERSIONS — the four converted sites call the one
 *      formatter and no longer carry their old rendering. These
 *      are source pins because the components need a running app
 *      plus a backend quote/cart to render; the behavioural
 *      evidence for the same sites is the T195m screenshot set.
 *
 *  (3) THE DECISION SITES STAY — the samples page and the simple
 *      flow's summary price label render raw values (no fixed
 *      2-decimal precision), so converting them would change the
 *      digits shown; they are pinned UNCHANGED here and listed as
 *      decision items in the T195m report.
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { formatMoney, formatMoneyPlain } from "../lib/money.ts"

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8")

const digitsOf = (s: string) =>
  s
    .replace(/[٠-٩]/g, (c) => String("٠١٢٣٤٥٦٧٨٩".indexOf(c)))
    .replace(/[^0-9]/g, "")

// Representative values from the converted surfaces' own code
// paths: compare-card prices (2.5, 4.99), the preset-quote fixture
// total/unit (409.99, 13.66), dashboard/cart-scale totals, a
// grouped-thousands value (Intl used to insert commas).
const FIXTURES = [2.5, 4.99, 409.99, 13.66, 5750, 1234.56, 0.5, 100000.75]

test("numbers proof: digit sequences are identical across old and new renderings", () => {
  for (const v of FIXTURES) {
    const standard = digitsOf(formatMoneyPlain(v))
    assert.equal(digitsOf(v.toFixed(2)), standard, `toFixed(2) digits for ${v}`)
    const intlEn = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "EGP",
      minimumFractionDigits: 2,
    }).format(v)
    assert.equal(digitsOf(intlEn), standard, `Intl en-US digits for ${v}`)
    const intlAr = new Intl.NumberFormat("ar-EG", {
      style: "currency",
      currency: "EGP",
      minimumFractionDigits: 2,
    }).format(v)
    assert.equal(digitsOf(intlAr), standard, `Intl ar-EG digits for ${v}`)
  }
})

test("the standard formatter: one label, amount first, isolate-wrapped, language-independent", () => {
  assert.equal(formatMoneyPlain(409.99), "409.99 EGP")
  assert.equal(formatMoney(409.99), "\u2066409.99 EGP\u2069")
  assert.equal(formatMoneyPlain(2.5), "2.50 EGP")
  assert.equal(formatMoneyPlain(Number.NaN), "—")
})

test("converted site: editor PriceCalculator delegates to the one formatter, no Intl currency", () => {
  const src = read("../components/editor/panels/PriceCalculator.tsx")
  assert.ok(src.includes('from "@/lib/money"'), "imports the standard formatter")
  assert.ok(!src.includes("Intl.NumberFormat"), "no local Intl currency formatter remains")
  assert.ok(src.includes("formatMoney(amount, currency)"), "formatPrice delegates to formatMoney")
})

test("converted site: editor summary footer renders total and unit through the one formatter", () => {
  const src = read("../components/editor/layout/EditorRightSidebar.tsx")
  assert.ok(src.includes("formatMoney(quote.total, quote.currency)"), "summary total converted")
  assert.ok(src.includes("formatMoney(quote.unit, quote.currency)"), "summary unit converted")
  assert.ok(!src.includes("quote.total.toFixed(2)"), "old total rendering gone")
  assert.ok(!src.includes("quote.unit.toFixed(2)"), "old unit rendering gone")
})

test("converted site: compare product card renders its price through the one formatter", () => {
  const src = read("../app/(shop)/compare/page.tsx")
  assert.ok(src.includes("formatMoney(product.price)"), "compare price converted")
  assert.ok(!src.includes("EGP {product.price.toFixed(2)}"), "old label-first rendering gone")
})

test("converted site: customer dashboard order total renders through the one formatter", () => {
  const src = read("../app/(customer)/dashboard/page.tsx")
  assert.ok(src.includes("formatMoney(order.total)"), "dashboard total converted")
  assert.ok(!src.includes("order.total.toFixed(2)"), "old rendering gone")
})

test("decision sites stay unchanged: raw-precision renderings are not silently converted", () => {
  // PORT NOTE (T197m-SNAPSHOT): on this base the samples page is the
  // auditor's replacement (an UnpublishedNotice; the fabricated
  // samples catalogue was removed upstream), so it renders no prices
  // at all — the D-1 raw-precision question is moot here and no raw
  // rendering remains to convert or pin. The pin asserts that absence.
  const samples = read("../app/(shop)/samples/page.tsx")
  assert.ok(!samples.includes("product.price"), "samples page renders no prices on this base (auditor replacement)")
  const flow = read("../lib/editor/simple-flow.ts")
  assert.ok(flow.includes("EGP ${price}"), "simple-flow summary label stays raw (decision item)")
})
