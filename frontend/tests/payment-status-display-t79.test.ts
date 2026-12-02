import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { paymentStatusDisplay } from "../lib/orders/projections.ts"

// T79 — what the order page's Payment card calls the payment.
// Pins: a cancelled order with a still-pending payment reads
// "not required" (the money was never needed — T75's
// do-not-transfer state), never a bare "pending"; a captured
// payment on a cancelled order still reads "paid" (the money
// WAS received; refunding it is a separate act); the projected
// statuses map to display kinds the page can label bilingually.

const order = (over: Record<string, unknown>) =>
  ({ status: "pending_review", paymentStatus: "pending", ...over }) as never

test("cancelled + pending payment reads not_required", () => {
  assert.equal(paymentStatusDisplay(order({ status: "cancelled" })), "not_required")
})

test("cancelled + captured payment still reads paid", () => {
  assert.equal(paymentStatusDisplay(order({ status: "cancelled", paymentStatus: "succeeded" })), "paid")
})

test("live orders map the projected statuses", () => {
  assert.equal(paymentStatusDisplay(order({})), "pending")
  assert.equal(paymentStatusDisplay(order({ paymentStatus: "succeeded" })), "paid")
  assert.equal(paymentStatusDisplay(order({ paymentStatus: "failed" })), "failed")
  assert.equal(paymentStatusDisplay(order({ paymentStatus: "refunded" })), "refunded")
  assert.equal(paymentStatusDisplay(order({ paymentStatus: "processing" })), "processing")
})

test("the order page labels method and status instead of rendering them raw", () => {
  const page = readFileSync(new URL("../app/(customer)/orders/[id]/page.tsx", import.meta.url), "utf8")
  // T116b (flagged update): the badge now goes through the
  // shared paymentStatusLabel — the paymentState-aware label —
  // instead of the page's own paymentStatusDisplay lookup.
  // Property unchanged: the status is labelled, never raw.
  assert.ok(page.includes("paymentStatusLabel(order, language)"), "status goes through the shared label helper")
  assert.ok(page.includes('"Bank transfer"'), "bank_transfer gets a real method label")
  assert.ok(!page.includes("<Badge variant=\"outline\">{order.paymentStatus}</Badge>"), "the raw status badge is gone")
})
