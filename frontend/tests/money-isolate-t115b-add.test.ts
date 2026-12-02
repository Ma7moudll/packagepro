// T115b addition (reviewer): formatMoney's rendering form
// wraps the amount in a LEFT-TO-RIGHT ISOLATE (U+2066) …
// POP DIRECTIONAL ISOLATE (U+2069) pair, so inside an RTL
// line the amount keeps its amount-then-code order instead
// of flipping to "EGP 7155.00". The plain string stays
// available as formatMoneyPlain for text-only uses.
// Assertions check codepoints numerically — the isolates
// are invisible, so a string that merely LOOKS right must
// not be able to pass.
import { test } from "node:test"
import assert from "node:assert/strict"
import { formatMoney, formatMoneyPlain } from "../lib/money.ts"

const LRI = 0x2066
const PDI = 0x2069

test("T115b-add: formatMoney wraps a real amount in an LTR isolate pair", () => {
  const rendered = formatMoney(7155)
  assert.equal(rendered.codePointAt(0), LRI, "first character is U+2066 LEFT-TO-RIGHT ISOLATE")
  assert.equal(rendered.codePointAt(rendered.length - 1), PDI, "last character is U+2069 POP DIRECTIONAL ISOLATE")
  assert.equal(rendered.slice(1, -1), "7155.00 EGP", "inside the isolate: the plain amount-then-code string")
  assert.equal(formatMoney(4000.5, "EGP").slice(1, -1), "4000.50 EGP")
})

test("T115b-add: formatMoneyPlain is the plain-string contract — no isolates, byte-identical to the pre-addition formatMoney", () => {
  assert.equal(formatMoneyPlain(7155), "7155.00 EGP")
  assert.equal(formatMoneyPlain(5750), "5750.00 EGP")
  assert.equal(formatMoneyPlain(1234567.8), "1234567.80 EGP", "still no grouping")
  assert.ok(!/[⁦⁩]/.test(formatMoneyPlain(7155)), "no isolate characters in the plain form")
  assert.equal(formatMoneyPlain(Number.NaN), "—")
})

test("T115b-add: the missing-amount dash stays bare in both forms (nothing to flip)", () => {
  assert.equal(formatMoney(Number.NaN), "—")
  assert.equal(formatMoney(Number.POSITIVE_INFINITY), "—")
  assert.equal(formatMoney(null as unknown as number), "—")
})
