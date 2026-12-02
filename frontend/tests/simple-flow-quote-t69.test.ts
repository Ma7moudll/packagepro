import { test } from "node:test"
import assert from "node:assert/strict"
import { resolveFlowProduct, buildFlowQuoteRequest, FlowQuoteRequired } from "../lib/editor/simple-flow-quote.ts"
import { createFlowState } from "../lib/editor/simple-flow.ts"

// T69 S0 — the simple-flow → catalogue-quote mapper. Pins: product
// slug / family / MOQ resolution, the priced material codes (the
// Egyptian-white flow code is NOT a rate-card code; its editorCode
// is), print-side mapping, quote-required products kept out of the
// priced path, and hard failures on unknown input (never a guessed
// mapping).

// Minimal product shape createFlowState needs (products-data itself
// is not imported: its module chain is not node-test friendly).
const mailer = { id: "mailer_box", defaultDimensions: { length: 265, width: 195, height: 60 } }

test("mailer_box resolves to its catalogue slug, family and MOQ", () => {
  const r = resolveFlowProduct("mailer_box")
  assert.ok(r)
  assert.equal(r.slug, "custom-mailer-box")
  assert.equal(r.productType, "box")
  assert.equal(r.moq, 30)
  assert.equal(r.quoteRequired, false)
})

test("the quote body carries mm dimensions and the priced material code", () => {
  const state = { ...createFlowState(mailer), dimensions: { length: 300, width: 200, height: 100 } }
  const { slug, body } = buildFlowQuoteRequest(state, 500)
  assert.equal(slug, "custom-mailer-box")
  assert.equal(body.quantity, 500)
  assert.deepEqual(body.dimensions, { length: 300, width: 200, height: 100, unit: "mm" })
  assert.equal(body.config?.material, "cardboard-kraft")
  assert.equal(body.config?.printSides, "outside_only")
  assert.equal(body.config?.finish, "none")
})

test("Egyptian white maps to its priced code, not its flow code", () => {
  const state = { ...createFlowState(mailer), materialCode: "egyptian-white" }
  assert.equal(buildFlowQuoteRequest(state, 500).body.config?.material, "corrugated-white")
  const imported = { ...createFlowState(mailer), materialCode: "cardboard-white" }
  assert.equal(buildFlowQuoteRequest(imported, 500).body.config?.material, "cardboard-white")
})

test("print side both maps to inside_outside", () => {
  const state = { ...createFlowState(mailer), printSide: "both" as const }
  assert.equal(buildFlowQuoteRequest(state, 500).body.config?.printSides, "inside_outside")
})

test("a quote-required product is kept out of the priced path", () => {
  const r = resolveFlowProduct("ecommerce_mailer_box")
  assert.ok(r)
  assert.equal(r.quoteRequired, true)
  const state = { ...createFlowState(mailer), productId: "ecommerce_mailer_box" }
  assert.throws(() => buildFlowQuoteRequest(state, 500), FlowQuoteRequired)
})

test("unknown product, material and print side fail loudly", () => {
  assert.equal(resolveFlowProduct("no_such_product"), null)
  const state = createFlowState(mailer)
  assert.throws(() => buildFlowQuoteRequest({ ...state, productId: "no_such_product" }, 500), /Unknown product/)
  assert.throws(() => buildFlowQuoteRequest({ ...state, materialCode: "no_such_material" }, 500), /Unknown material/)
  assert.throws(
    () => buildFlowQuoteRequest({ ...state, printSide: "sideways" as never }, 500),
    /Unknown print side/,
  )
})

test("a non-positive or non-integer quantity is refused by the mapper", () => {
  const state = createFlowState(mailer)
  assert.throws(() => buildFlowQuoteRequest(state, 0), /quantity/)
  assert.throws(() => buildFlowQuoteRequest(state, 12.5), /quantity/)
})
