// Batch T99 — the shipping VAT switch (the user's decision
// 2026-11-29: shipping carries NO VAT by default, with an on/off
// switch in the admin page). Pins: the describe line for both
// switch states in both languages, and the wiring — the admin
// VAT block carries the switch, sends taxShipping with the save,
// and the API types carry the field both ways.
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { describeTaxShipping } from "../lib/admin/tax-settings.ts"

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8")

test("describeTaxShipping: off says shipping is not taxed, both languages", () => {
  assert.deepEqual(describeTaxShipping(false, "en"), {
    label: "Apply VAT to shipping",
    hint: "Off: VAT is charged on items only; shipping is added untaxed.",
  })
  assert.deepEqual(describeTaxShipping(false, "ar"), {
    label: "تطبيق ضريبة القيمة المضافة على الشحن ‡",
    hint: "مغلق: تُحسب الضريبة على المنتجات فقط، ويُضاف الشحن دون ضريبة. ‡",
  })
})

test("describeTaxShipping: on says VAT covers shipping too, both languages", () => {
  assert.deepEqual(describeTaxShipping(true, "en"), {
    label: "Apply VAT to shipping",
    hint: "On: VAT is charged on items and shipping together.",
  })
  assert.deepEqual(describeTaxShipping(true, "ar"), {
    label: "تطبيق ضريبة القيمة المضافة على الشحن ‡",
    hint: "مفتوح: تُحسب الضريبة على المنتجات والشحن معًا. ‡",
  })
})

test("the API types carry taxShipping in the view and the save body", () => {
  const api = read("../lib/api/tax-settings.ts")
  assert.match(api, /taxShipping: boolean/)
  assert.match(api, /taxShipping/)
})

test("the admin VAT block renders the switch and saves taxShipping", () => {
  const component = read("../components/admin/tax-settings.tsx")
  assert.match(component, /describeTaxShipping\(taxShipping, language\)/)
  assert.match(component, /checked=\{taxShipping\}/)
  assert.match(component, /taxSettingsApi\.update\(\{ enabled, ratePercent: parsed\.value, taxShipping \}\)/)
})
