import { test } from "node:test"
import assert from "node:assert/strict"
import { buildFlowCartItem } from "../lib/editor/simple-flow-quote.ts"
import { FlowQuoteRequired } from "../lib/editor/simple-flow-quote.ts"
import { createFlowState } from "../lib/editor/simple-flow.ts"

// T72 S3 — the add-to-cart payload for a simple-flow line. Pins:
// the catalogue identity comes from the S0 resolution; the priced
// material code is used in both places the cart reads it; the
// configuration is attached, but NO price is ever sent (the server
// re-prices authoritatively) and there is no variant or design
// session on a flow line; quote-required products cannot build a
// payload at all.

const mailer = { id: "mailer_box", defaultDimensions: { length: 265, width: 195, height: 60 } }
const state = { ...createFlowState(mailer), dimensions: { length: 300, width: 200, height: 100 } }

test("the payload carries catalogue identity and configuration, in mm", () => {
  const item = buildFlowCartItem(state, 500)
  assert.equal(item.productType, "box")
  assert.equal(item.productId, "prod-mailer-box")
  assert.equal(item.quantity, 500)
  assert.deepEqual(item.dimensions, { length: 300, width: 200, height: 100, unit: "mm" })
  assert.equal(item.materialCode, "cardboard-kraft")
  assert.deepEqual(item.config, { material: "cardboard-kraft", printSides: "outside_only", finish: "none" })
})

test("Egyptian white is sent under its priced code in both fields", () => {
  const item = buildFlowCartItem({ ...state, materialCode: "egyptian-white" }, 500)
  assert.equal(item.materialCode, "corrugated-white")
  assert.equal(item.config?.material, "corrugated-white")
})

test("no price, variant or session is ever attached", () => {
  const item = buildFlowCartItem(state, 500) as unknown as Record<string, unknown>
  for (const key of ["variantId", "sessionId", "designId", "price", "unitPrice", "totalPrice", "sku", "templateId"]) {
    assert.ok(!(key in item), `payload must not carry ${key}`)
  }
})

test("quote-required and unknown configurations cannot build a payload", () => {
  assert.throws(() => buildFlowCartItem({ ...state, productId: "ecommerce_mailer_box" }, 500), FlowQuoteRequired)
  assert.throws(() => buildFlowCartItem({ ...state, materialCode: "nope" }, 500), /Unknown material/)
})
