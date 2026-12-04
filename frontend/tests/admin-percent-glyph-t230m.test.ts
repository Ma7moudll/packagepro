import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

// T230m — reviewer decision (2026-12-04): the admin tax-settings
// status sentence (the describe() VAT-on string in
// components/admin/tax-settings.tsx) was the one U+066A occurrence
// T223m deliberately left, because it sits on a different rendering
// path from formatVatLabel. The reviewer has now approved changing
// that last glyph too: the Arabic percent sign U+066A becomes the
// plain ASCII "%", matching the rest of the app. Glyph only — no
// wording change, no rephrasing, and no other U+066A occurrence
// anywhere in the tree changes.
//
// This file intentionally never contains the literal U+066A
// character; it is written as the escape below so the file itself
// does not add an occurrence to the census.

const AR_PERCENT = "\u066A" // the U+066A code point, as an escape on purpose
const ADMIN_COMPONENT = new URL("../components/admin/tax-settings.tsx", import.meta.url)

function adminSource(): string {
  return readFileSync(ADMIN_COMPONENT, "utf8")
}

// Extract the trailing glyph of the AR VAT-on template literal and
// interpolate the rate exactly as the component's describe() does
// (template literal with ${rate}).
function deriveArSentence(rate: number): { sentence: string; glyph: string } {
  const source = adminSource()
  const match = source.match(/`ضريبة القيمة المضافة مفعّلة بنسبة \$\{rate\}(.)`/u)
  assert.ok(match, "the AR VAT-on template literal is present in the admin component")
  const glyph = match[1]
  return { sentence: `ضريبة القيمة المضافة مفعّلة بنسبة ${rate}${glyph}`, glyph }
}

test("the admin AR VAT-on sentence ends the rate with the ASCII % and no U+066A", () => {
  const { sentence, glyph } = deriveArSentence(14)
  assert.equal(glyph, "%", "the glyph after ${rate} in the AR sentence is the ASCII percent sign")
  assert.equal(sentence, "ضريبة القيمة المضافة مفعّلة بنسبة 14%")
  assert.ok(!sentence.includes(AR_PERCENT), "the derived AR sentence carries no U+066A")
})

test("the admin AR VAT-on sentence interpolates other rates with the ASCII %", () => {
  assert.equal(deriveArSentence(0).sentence, "ضريبة القيمة المضافة مفعّلة بنسبة 0%")
  assert.equal(deriveArSentence(14.5).sentence, "ضريبة القيمة المضافة مفعّلة بنسبة 14.5%")
})

test("the admin component contains no U+066A anywhere", () => {
  assert.ok(
    !adminSource().includes(AR_PERCENT),
    "no U+066A remains in components/admin/tax-settings.tsx",
  )
})

test("the EN twin and the VAT-off pair are byte-unchanged (guard)", () => {
  const source = adminSource()
  assert.ok(
    source.includes("`VAT on at ${rate}%`"),
    "the EN VAT-on template still uses the ASCII %",
  )
  assert.ok(
    source.includes('t("VAT off", "ضريبة القيمة المضافة معطّلة")'),
    "the VAT-off EN/AR pair is untouched",
  )
})
