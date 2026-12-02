/**
 * EGP price display formatter — formatting-only proof.
 *
 * The one customer-surface formatter (lib/money.ts) must never
 * change a NUMBER: every finite amount that goes in must be
 * recoverable from the rendered string byte-for-byte (to the
 * formatter's own 2dp contract), and the only transformation is
 * presentational (2dp, currency suffix, bidi isolate wrap).
 *
 * This test pins that contract: the numeric value before and
 * after formatting is byte-identical; the formatter holds no
 * state and performs no arithmetic on the amount beyond the
 * fixed 2dp rendering.
 */
import { test } from "node:test"
import assert from "node:assert/strict"

import { formatMoney, formatMoneyPlain } from "../lib/money.ts"

const AMOUNTS = [
  0, 0.05, 1, 50, 150, 190.6, 2322.32, 16588, 19060.32, 47299.76,
  1000000, 999999.99, 0.1, 0.2, 0.3, 123456789.12,
]

test("every formatted amount parses back to the identical number (2dp contract)", () => {
  for (const a of AMOUNTS) {
    const rendered = formatMoneyPlain(a)
    const numericPart = rendered.replace(/ EGP$/, "")
    // byte-identical value at the formatter's 2dp contract:
    assert.equal(numericPart, a.toFixed(2), `rendering of ${a} altered the number`)
    assert.equal(Number(numericPart), Number(a.toFixed(2)), `parsed value of ${a} differs`)
  }
})

test("the rendered string carries no grouping, no rounding beyond 2dp, amount first", () => {
  assert.equal(formatMoneyPlain(16588), "16588.00 EGP")
  assert.equal(formatMoneyPlain(2322.32), "2322.32 EGP")
  assert.equal(formatMoneyPlain(19060.32), "19060.32 EGP")
  assert.equal(formatMoneyPlain(0.05), "0.05 EGP")
  assert.equal(formatMoneyPlain(1000000), "1000000.00 EGP")
})

test("the render form only wraps the identical plain string in bidi isolates", () => {
  for (const a of AMOUNTS) {
    const plain = formatMoneyPlain(a)
    assert.equal(formatMoney(a), `⁦${plain}⁩`)
    // stripping the two isolate code points yields the plain form byte-for-byte:
    assert.equal(formatMoney(a).replace(/[⁦⁩]/g, ""), plain)
  }
})

test("non-finite amounts render as the bare dash, never as a number-like string", () => {
  for (const bad of [NaN, Infinity, -Infinity]) {
    assert.equal(formatMoneyPlain(bad), "—")
    assert.equal(formatMoney(bad), "—")
  }
})

test("the formatter is pure: repeated calls are byte-identical and hold no state", () => {
  const first = formatMoney(19060.32)
  for (let i = 0; i < 50; i++) formatMoney(Math.random() * 1e6)
  assert.equal(formatMoney(19060.32), first)
})
