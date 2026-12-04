import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync, readdirSync } from "node:fs"
import { formatVatLabel } from "../lib/admin/tax-settings.ts"

// T223m — reviewer decision (2026-12-04, resolving the T213m D1
// item): in the Arabic VAT display, the percent sign next to the
// Latin digits is the plain Latin "%", not the Arabic percent
// sign U+066A. The decision covers the VAT label rendering path
// (formatVatLabel and the surfaces it feeds). Every other AR
// percent display is censused and left byte-unchanged; the one
// other U+066A user in product source — the admin tax-settings
// status sentence — is a different rendering path (an admin-side
// string, not fed by formatVatLabel) and was pinned here as
// deliberately LEFT by T223m. T230m (reviewer decision,
// 2026-12-04) later approved changing that last glyph too, so
// the census leg below now expects ZERO U+066A occurrences in
// product source; the amendment is disclosed in T230m's report
// with the old and new expected counts.

const AR_PERCENT = "٪" // U+066A

test("the AR VAT label uses the plain Latin % and no U+066A", () => {
  const label = formatVatLabel(0.14, "ar")
  assert.equal(label, "ضريبة القيمة المضافة (14%)")
  assert.ok(label.includes("%"), "the AR VAT label carries the Latin %")
  assert.ok(!label.includes(AR_PERCENT), "the AR VAT label carries no U+066A")
  assert.equal(formatVatLabel(14, "ar"), "ضريبة القيمة المضافة (14%)")
})

test("the AR VAT label keeps fractional rates with the Latin %", () => {
  assert.equal(formatVatLabel(0.145, "ar"), "ضريبة القيمة المضافة (14.5%)")
  assert.equal(formatVatLabel(0, "ar"), "ضريبة القيمة المضافة (0%)")
})

test("the AR VAT label digits stay Latin (no Arabic-Indic digits)", () => {
  const label = formatVatLabel(0.1425, "ar")
  assert.ok(/[0-9]/.test(label), "the AR VAT label contains Latin digits")
  assert.ok(
    !/[٠-٩۰-۹]/.test(label),
    "the AR VAT label contains no Arabic-Indic or Extended Arabic-Indic digits",
  )
})

test("the EN VAT label is unchanged", () => {
  assert.equal(formatVatLabel(0.14, "en"), "VAT (14%)")
  assert.equal(formatVatLabel(0.145, "en"), "VAT (14.5%)")
  assert.equal(formatVatLabel(0, "en"), "VAT (0%)")
})

test("the VAT consumers still render through formatVatLabel", () => {
  const cart = readFileSync(new URL("../app/(shop)/cart/page.tsx", import.meta.url), "utf8")
  assert.ok(cart.includes("formatVatLabel("), "the cart renders the VAT label via formatVatLabel")
  const checkout = readFileSync(new URL("../app/(shop)/checkout/page.tsx", import.meta.url), "utf8")
  assert.ok(
    checkout.includes("formatVatLabel("),
    "checkout renders the VAT label via formatVatLabel",
  )
  const flow = readFileSync(
    new URL("../components/editor/simple/SimpleEditorFlow.tsx", import.meta.url),
    "utf8",
  )
  assert.ok(
    flow.includes("formatVatLabel("),
    "the simple editor flow renders the VAT label via formatVatLabel",
  )
})

function sourceFilesWithArPercent(): string[] {
  const root = new URL("../", import.meta.url)
  const found: string[] = []
  const walk = (rel: string) => {
    for (const entry of readdirSync(new URL(rel, root), { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === ".next" || entry.name === "tests") continue
      const child = rel + entry.name
      if (entry.isDirectory()) walk(child + "/")
      else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
        const text = readFileSync(new URL(child, root), "utf8")
        if (text.includes(AR_PERCENT)) found.push(child.replace(/^\.\//, ""))
      }
    }
  }
  walk("./")
  return found.sort()
}

test("census: after T230m no U+066A remains in product source, and the admin sentence uses the ASCII %", () => {
  // T223m expected ["components/admin/tax-settings.tsx"] here (the
  // admin status sentence, deliberately left). T230m changed that
  // sentence's glyph, so the expected product-source list is now
  // empty — old count 1 file / 1 occurrence, new count 0 / 0.
  assert.deepEqual(sourceFilesWithArPercent(), [])
  const admin = readFileSync(
    new URL("../components/admin/tax-settings.tsx", import.meta.url),
    "utf8",
  )
  assert.ok(
    admin.includes("بنسبة ${rate}%"),
    "the admin VAT status sentence now ends the rate with the ASCII %",
  )
  assert.ok(
    !admin.includes(AR_PERCENT),
    "the admin VAT status sentence carries no U+066A",
  )
})

test("census: the only U+066A left in the frontend tree is this file's own census constant", () => {
  // Whole-tree inventory (tests included), scanned with an
  // independent code-point construction so the result does not
  // depend on the AR_PERCENT constant it also inventories.
  const needle = String.fromCodePoint(0x066a)
  const root = new URL("../", import.meta.url)
  const found: string[] = []
  const walk = (rel: string) => {
    for (const entry of readdirSync(new URL(rel, root), { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === ".next") continue
      const child = rel + entry.name
      if (entry.isDirectory()) walk(child + "/")
      else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
        const text = readFileSync(new URL(child, root), "utf8")
        if (text.includes(needle)) found.push(child.replace(/^\.\//, ""))
      }
    }
  }
  walk("./")
  assert.deepEqual(found.sort(), ["tests/vat-percent-glyph-t223m.test.ts"])
})
