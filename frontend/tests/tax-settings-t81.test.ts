import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
  formatPercent,
  formatVatLabel,
  parseRateInput,
  showVatLine,
} from "../lib/admin/tax-settings.ts"

// T81 — the VAT helpers. parseRateInput mirrors the backend's
// validation exactly (the backend remains the authority; a
// refusal from it is rendered verbatim by the admin block).
// The VAT line exists only when a tax was charged, and its
// label carries the rate that produced it.

test("parseRateInput accepts valid percentages", () => {
  assert.deepEqual(parseRateInput("14"), { ok: true, value: 14 })
  assert.deepEqual(parseRateInput(" 14.25 "), { ok: true, value: 14.25 })
  assert.deepEqual(parseRateInput("0"), { ok: true, value: 0 })
  assert.deepEqual(parseRateInput("100"), { ok: true, value: 100 })
})

test("parseRateInput refuses empty, non-numeric, out-of-range and over-precise input", () => {
  assert.deepEqual(parseRateInput(""), { ok: false, error: "empty" })
  assert.deepEqual(parseRateInput("abc"), { ok: false, error: "nan" })
  assert.deepEqual(parseRateInput("-1"), { ok: false, error: "range" })
  assert.deepEqual(parseRateInput("100.5"), { ok: false, error: "range" })
  assert.deepEqual(parseRateInput("14.255"), { ok: false, error: "precision" })
})

test("the VAT label carries the rate in both languages", () => {
  assert.equal(formatPercent(0.14), "14")
  assert.equal(formatPercent(0.1425), "14.25")
  assert.equal(formatVatLabel(0.14, "en"), "VAT (14%)")
  assert.equal(formatVatLabel(0.14, "ar"), "ضريبة القيمة المضافة (14%)")
})

test("the VAT line shows only when tax was charged", () => {
  assert.equal(showVatLine(0), false)
  assert.equal(showVatLine(616.94), true)
})

test("the surfaces are wired: admin block mounted, summary and cart label VAT with the rate", () => {
  const finance = readFileSync(new URL("../app/admin/finance/page.tsx", import.meta.url), "utf8")
  assert.ok(finance.includes("TaxSettings"), "the finance page mounts the VAT block")
  const flow = readFileSync(
    new URL("../components/editor/simple/SimpleEditorFlow.tsx", import.meta.url),
    "utf8",
  )
  assert.ok(flow.includes("formatVatLabel"), "the simple-flow summary labels VAT with its rate")
  const cart = readFileSync(new URL("../app/(shop)/cart/page.tsx", import.meta.url), "utf8")
  assert.ok(cart.includes("formatVatLabel"), "the cart labels VAT with its rate")
  assert.ok(cart.includes("showVatLine"), "the cart hides the line when no VAT was charged")
})
