// T115 — one money formatter for the customer surfaces, and
// a VAT label that cannot print nonsense. The formatter is
// language-independent by design: Latin digits, two
// decimals, amount first, currency code after — the same
// string in Arabic and English; only surrounding labels
// change language.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { formatMoney, formatMoneyPlain } from "../lib/money.ts"
import { formatVatLabel, normaliseVatRatePercent } from "../lib/admin/tax-settings.ts"

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8")

test("T115: formatMoney is amount-then-code, Latin digits, two decimals, no grouping", () => {
  // T115b addition (flagged pin update): the plain-string
  // pins move to formatMoneyPlain unchanged; formatMoney
  // itself now returns the LTR-isolated rendering form.
  assert.equal(formatMoneyPlain(5750), "5750.00 EGP")
  assert.equal(formatMoneyPlain(5750, "EGP"), "5750.00 EGP")
  assert.equal(formatMoneyPlain(0), "0.00 EGP")
  assert.equal(formatMoneyPlain(1234567.8), "1234567.80 EGP", "no thousands grouping — the named surfaces never grouped")
  assert.equal(formatMoneyPlain(99.9), "99.90 EGP")
  assert.match(formatMoneyPlain(5750), /^[0-9.]+ EGP$/, "Latin digits only — no locale digits in either language")
  assert.equal(formatMoney(5750), "\u20665750.00 EGP\u2069", "the rendering form wraps the plain string in an LTR isolate pair")
})

test("T115: formatMoney renders the unknown amount as a dash, never NaN", () => {
  assert.equal(formatMoney(Number.NaN), "—")
  assert.equal(formatMoney(Number.POSITIVE_INFINITY), "—")
})

test("T115: the VAT label accepts decimal or percent units and prints the same label", () => {
  assert.equal(formatVatLabel(0.14, "en"), "VAT (14%)")
  assert.equal(formatVatLabel(14, "en"), "VAT (14%)", "percent units no longer print 1400%")
  assert.equal(formatVatLabel(14, "ar"), "ضريبة القيمة المضافة (14٪)")
  assert.equal(formatVatLabel(0.14, "ar"), "ضريبة القيمة المضافة (14٪)")
  assert.equal(formatVatLabel(0, "en"), "VAT (0%)")
  assert.equal(formatVatLabel(0.145, "en"), "VAT (14.5%)", "fractional rates survive")
})

test("T115: nonsense VAT rates are clamped, never printed raw", () => {
  // The clamp: units are normalised first (<= 1 is a
  // decimal, > 1 is a percent), then the percent is clamped
  // into [0, 100]; non-finite input becomes 0.
  assert.equal(normaliseVatRatePercent(1400), 100)
  assert.equal(formatVatLabel(1400, "en"), "VAT (100%)")
  assert.equal(normaliseVatRatePercent(-5), 0)
  assert.equal(formatVatLabel(-5, "en"), "VAT (0%)")
  assert.equal(normaliseVatRatePercent(Number.NaN), 0)
  assert.equal(formatVatLabel(Number.NaN, "en"), "VAT (0%)")
  assert.equal(normaliseVatRatePercent(0.14), 14)
  assert.equal(normaliseVatRatePercent(14), 14)
  assert.equal(normaliseVatRatePercent(1), 100, "a decimal 1 is 100%")
})

test("T115: cart, checkout, orders list, order detail, approve and billing print money through the one formatter", () => {
  for (const rel of [
    "../app/(shop)/cart/page.tsx",
    "../app/(shop)/checkout/page.tsx",
    "../app/(customer)/orders/page.tsx",
    "../app/(customer)/orders/[id]/page.tsx",
    "../app/(customer)/orders/[id]/approve/page.tsx",
    "../app/(customer)/billing/page.tsx",
  ]) {
    const src = read(rel)
    assert.match(src, /from "@\/lib\/money"/, rel + " imports the shared formatter")
    assert.match(src, /formatMoney\(/, rel + " calls the shared formatter")
  }
  const cart = read("../app/(shop)/cart/page.tsx")
  const checkout = read("../app/(shop)/checkout/page.tsx")
  assert.doesNotMatch(cart, /const formatMoney = /, "the cart's local formatter is gone")
  assert.doesNotMatch(checkout, /const formatMoney = /, "the checkout's local formatter is gone")
  const detail = read("../app/(customer)/orders/[id]/page.tsx")
  assert.doesNotMatch(detail, /\.toFixed\(2\)\} \{currency\}/, "the order detail's raw money expressions are gone")
  assert.doesNotMatch(detail, /\.toFixed\(2\) \{currency\}/, "the order detail's raw money expressions are gone")
})
