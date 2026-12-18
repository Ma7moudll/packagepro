/**
 * Batch T110 tests: F7 polish — four small, separately-listed fixes.
 * 1. The cart quantity input (w-16) clips 3–4 digit quantities.
 * 2. The checkout item line showed its amount with no currency
 *    suffix while every summary row had one.
 * 3. Customer-page dates used the browser default locale (US
 *    format on Arabic pages); they now go through one helper.
 *    T110b: the reviewer's decision lands — Arabic dates use
 *    Latin digits ("ar-EG-u-nu-latn"), and the reviews page and
 *    template detail page join the same helper.
 * 4. The header cart badge was a fixed 20px circle; a summed
 *    quantity of 2–3 digits overflowed it over the icon.
 */
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync, readdirSync } from "node:fs"
import { formatDate } from "../lib/utils.ts"

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8")
const cart = read("../app/(shop)/cart/page.tsx")
const checkout = read("../app/(shop)/checkout/page.tsx")
const navbar = read("../components/layout/navbar.tsx")

test("T110: the cart quantity input fits 3–4 digits", () => {
  assert.match(cart, /className="w-24 text-center h-8"/)
  assert.doesNotMatch(cart, /className="w-16 text-center h-8"/)
})

test("T110: the checkout item line carries the currency suffix like every other row", () => {
  assert.match(checkout, /item\.totalPrice == null \? \(language === "ar" \? "السعر عند الطلب" : "Price on request"\) : formatMoney\(item\.totalPrice, currency\)/); assert.match(cart, /unavailableCartLines\(cart\?\.items\)\.length > 0 \? \(\s*<Button className="w-full" size="lg" disabled>/)
  assert.doesNotMatch(checkout, /\{item\.totalPrice\.toFixed\(2\)\}/)
})

test("T110: the cart badge grows with the count instead of overflowing a fixed circle", () => {
  assert.match(navbar, /min-w-\[20px\][^"]*px-1/)
  assert.doesNotMatch(navbar, /h-5 w-5 rounded-full p-0 flex items-center justify-center text-xs/)
})

test("T110b: formatDate renders English exactly as before and Arabic via ar-EG-u-nu-latn", () => {
  assert.equal(formatDate("2026-11-29T10:00:00.000Z", "en"), "11/29/2026")
  const ar = formatDate("2026-11-29T10:00:00.000Z", "ar")
  assert.notEqual(ar, "11/29/2026")
  assert.equal(ar, new Date("2026-11-29T10:00:00.000Z").toLocaleDateString("ar-EG-u-nu-latn"), "Arabic goes through the ar-EG-u-nu-latn locale")
  assert.match(ar, /29/)
  assert.match(ar, /11/)
  assert.match(ar, /2026/)
  assert.doesNotMatch(ar, /[٠-٩]/, "Latin digits, not Arabic-Indic digits")
  assert.ok(!ar.includes("1448") && !ar.includes("١٤٤٨"), "Gregorian year, not the Hijri year ar-SA would give")
})

test("T110: every customer date call site goes through the helper", () => {
  for (const rel of [
    "../app/(customer)/billing/page.tsx",
    "../app/(customer)/dashboard/page.tsx",
    "../app/(customer)/designs/[id]/page.tsx",
    "../app/(customer)/designs/page.tsx",
    "../app/(customer)/orders/[id]/page.tsx",
    "../app/(customer)/orders/page.tsx",
    "../app/(customer)/reviews/page.tsx",
    "../app/(shop)/templates/[slug]/page.tsx",
    "../app/price-alerts/page.tsx",
  ]) {
    const src = read(rel)
    assert.match(src, /formatDate\(/, rel)
    assert.doesNotMatch(src, /\.toLocaleDateString\(\)/, rel + " has no bare browser-default date left")
    assert.doesNotMatch(src, /ar-SA/, rel + " no longer uses the Hijri-calendar locale")
  }
})

test("T110c: no customer client page uses ar-SA or a bare locale-less date call", () => {
  // The scan covers the client-page route trees. The blog
  // pages are server components with no language source —
  // their date calls are listed in the T110c report as a
  // separate finding, outside this pin and this patch.
  const roots = ["../app/(customer)", "../app/(shop)", "../app/(auth)", "../app/price-alerts"]
  const files: string[] = []
  const walk = (rel: string) => {
    for (const entry of readdirSync(new URL(rel, import.meta.url), { withFileTypes: true })) {
      const child = rel + "/" + entry.name
      if (entry.isDirectory()) walk(child)
      else if (entry.name.endsWith(".tsx") || entry.name.endsWith(".ts")) files.push(child)
    }
  }
  for (const root of roots) walk(root)
  assert.ok(files.length > 40, "the scan actually covers the customer trees")
  for (const rel of files) {
    const src = read(rel)
    assert.doesNotMatch(src, /ar-SA/, rel + " must not use the Hijri-calendar locale")
    assert.doesNotMatch(src, /\.toLocaleDateString\(\s*\)/, rel + " must not use a bare browser-default date")
  }
})

test("T110d: English output is byte-identical to the call it replaces", () => {
  // The replaced call was new Date(v).toLocaleDateString()
  // with no arguments. Under this runtime's default locale
  // that is the en-US rendering — exactly what the helper
  // pins for English. (In a browser whose default locale is
  // not en-US the bare call followed the browser; the helper
  // makes English deterministic, which is the T110 rule.)
  for (const v of ["2026-11-29T10:00:00.000Z", "2024-01-20T00:00:00.000Z", "2025-06-15T23:59:59.000Z"]) {
    assert.equal(new Date(v).toLocaleDateString(), new Date(v).toLocaleDateString("en-US"), "bare call == en-US under the default locale")
    assert.equal(formatDate(v, "en"), new Date(v).toLocaleDateString(), "helper English == the replaced bare call")
  }
})

