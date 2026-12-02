import { test } from "node:test"
import assert from "node:assert/strict"
import { manualPaymentDisplay } from "../lib/orders/projections.ts"

// T75 — which bank-transfer block (if any) the order page shows.
// Pins: a pending manual payment on a live order shows the
// instructions; captured shows "received"; refunded and failed
// have their own states; a CANCELLED order overrides the pending
// instructions (the customer must not transfer); non-manual
// orders show nothing.

const manual = { reference: "bank-transfer-order-1", instructions: "Example Bank — 000-TEST", status: "pending" }
const order = (over: Record<string, unknown>) =>
  ({ status: "pending_review", paymentStatus: "pending", manualPayment: manual, ...over }) as never

test("pending manual payment on a live order shows the instructions", () => {
  assert.equal(manualPaymentDisplay(order({})), "instructions")
})

test("captured shows received; refunded and failed have their own states", () => {
  assert.equal(manualPaymentDisplay(order({ paymentStatus: "succeeded" })), "received")
  assert.equal(manualPaymentDisplay(order({ paymentStatus: "refunded" })), "refunded")
  assert.equal(manualPaymentDisplay(order({ paymentStatus: "failed" })), "failed")
})

test("a cancelled order overrides the pending instructions", () => {
  assert.equal(manualPaymentDisplay(order({ status: "cancelled" })), "cancelled")
})

test("non-manual orders show nothing", () => {
  assert.equal(manualPaymentDisplay(order({ manualPayment: null })), null)
  assert.equal(manualPaymentDisplay(order({ manualPayment: undefined })), null)
})
