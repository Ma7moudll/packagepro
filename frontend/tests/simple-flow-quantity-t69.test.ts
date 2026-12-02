import { test } from "node:test"
import assert from "node:assert/strict"
import {
  FLOW_STEPS,
  createFlowState,
  selectProduct,
  applyTemplate,
  setQuantity,
  validateFlowQuantity,
} from "../lib/editor/simple-flow.ts"
import { buildFlowQuoteRequest } from "../lib/editor/simple-flow-quote.ts"
import { simpleFlowEnabled } from "../lib/editor/simple-flow-flags.ts"

// T69 S1 — quantity in the simple flow. Pins: the default is the
// product's catalogue MOQ and follows product changes; below-MOQ
// is stored and warned about, never silently raised; large values
// are never silently clamped; non-numeric input is stored as NaN
// and warned about (the size fields' rule); fractional input is
// rounded to whole units (quantities are integers everywhere
// downstream: the quote schema and the cart schema both require
// int); the step list and the flag gate do not change.

const mailer = { id: "mailer_box", defaultDimensions: { length: 265, width: 195, height: 60 } }
const pouch = { id: "stand_up_pouch", defaultDimensions: { length: 200, width: 150, height: 80 } }

test("default quantity is the product's MOQ (mailer 30)", () => {
  assert.equal(createFlowState(mailer).quantity, 30)
})

test("changing product resets quantity to the new product's MOQ (pouch 100)", () => {
  const state = setQuantity(createFlowState(mailer), 500)
  assert.equal(selectProduct(state, pouch).quantity, 100)
})

test("applying a template for another product also resets quantity to its MOQ", () => {
  const state = setQuantity(createFlowState(pouch), 900)
  const applied = applyTemplate(state, "starter-mailer")
  assert.equal(applied.productId, "mailer_box")
  assert.equal(applied.quantity, 30)
})

test("below MOQ: stored as given, warning names the MOQ, in both languages", () => {
  const state = setQuantity(createFlowState(mailer), 10)
  assert.equal(state.quantity, 10)
  const warning = validateFlowQuantity(state)
  assert.ok(warning)
  assert.match(warning.en, /30/)
  assert.match(warning.ar, /30/)
})

test("at and above MOQ there is no warning, and large values are not clamped", () => {
  assert.equal(validateFlowQuantity(setQuantity(createFlowState(mailer), 30)), null)
  const big = setQuantity(createFlowState(mailer), 1_000_000)
  assert.equal(big.quantity, 1_000_000)
  assert.equal(validateFlowQuantity(big), null)
})

test("non-numeric input is stored as NaN and warned about, never coerced to 0", () => {
  const state = setQuantity(createFlowState(mailer), Number.NaN)
  assert.ok(Number.isNaN(state.quantity))
  assert.ok(validateFlowQuantity(state))
})

test("fractional quantities round to whole units", () => {
  assert.equal(setQuantity(createFlowState(mailer), 500.6).quantity, 501)
  assert.equal(setQuantity(createFlowState(mailer), 500.4).quantity, 500)
})

test("the summary's quote request uses the state's quantity (S0 + S1 together)", () => {
  const state = setQuantity(createFlowState(mailer), 250)
  assert.equal(buildFlowQuoteRequest(state, state.quantity).body.quantity, 250)
})

test("flag-off behaviour is untouched: five steps, flag still defaults off", () => {
  assert.deepEqual(FLOW_STEPS.map((s) => s.id), ["product", "size", "material", "artwork", "summary"])
  assert.equal(simpleFlowEnabled(), false)
})
