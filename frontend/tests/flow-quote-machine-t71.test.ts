import { ApiClientError } from "../lib/api/client.ts"
import { test } from "node:test"
import assert from "node:assert/strict"
import { createFlowQuoteMachine } from "../lib/editor/flow-quote-machine.ts"
import { createFlowState } from "../lib/editor/simple-flow.ts"
import type { CatalogQuote } from "../../shared/types/index.ts"

// T71 S2 — the summary live-price machine. Pins: the request is the
// S0 mapper's (slug + body), success lands in priced with the
// server quote verbatim, quote-required products never reach the
// network, server validation errors map to named kinds, a non-EGP
// answer is treated as unavailable, a stale response cannot
// overwrite a newer request, and a disabled machine never calls.

const mailer = { id: "mailer_box", defaultDimensions: { length: 265, width: 195, height: 60 } }
const state = { ...createFlowState(mailer), dimensions: { length: 300, width: 200, height: 100 } }

function quoteResult(total: number, currency = "EGP"): CatalogQuote {
  return {
    product: { id: "prod-mailer-box", slug: "custom-mailer-box", name: "x", productType: "box", boxType: "mailer", customisation: "full", moq: 30, thumbnail: null },
    variant: { id: null, sku: "s", sizeCode: null, dimensions: { length: 300, width: 200, height: 100, unit: "mm" }, custom: true },
    quantity: 500, moq: 30, config: [],
    material: { code: "cardboard-kraft", name: "Kraft", unitPrice: 1, currency },
    breakdown: { surfaceArea: 1, materialCost: 1, conversionCost: 1, optionsMarkup: 0, discountFactor: 1, discountApplied: 0, marginAmount: 0, subtotal: total, tax: 0, shippingEstimate: 10, total },
    totalPrice: total, unitPrice: total / 500, tiers: [],
  } as unknown as CatalogQuote
}

test("the request is built by the S0 mapper (slug, priced material, quantity)", async () => {
  const seen: Array<{ slug: string; body: unknown }> = []
  const m = createFlowQuoteMachine({
    quote: async (slug, body) => { seen.push({ slug, body }); return quoteResult(1000) },
  })
  await m.request(state, 500)
  assert.equal(seen.length, 1)
  assert.equal(seen[0].slug, "custom-mailer-box")
  const body = seen[0].body as { quantity: number; config?: Record<string, string> }
  assert.equal(body.quantity, 500)
  assert.equal(body.config?.material, "cardboard-kraft")
  const priced = m.state()
  assert.equal(priced.status, "priced")
  if (priced.status === "priced") assert.equal(priced.quote.totalPrice, 1000)
})

test("Egyptian white is requested under its priced code", async () => {
  let seenBody: { config?: Record<string, string> } | undefined
  const m = createFlowQuoteMachine({
    quote: async (_slug, body) => { seenBody = body as never; return quoteResult(1000) },
  })
  await m.request({ ...state, materialCode: "egyptian-white" }, 500)
  assert.equal(seenBody?.config?.material, "corrugated-white")
})

test("quote-required products land in quote state without any request", async () => {
  let calls = 0
  const m = createFlowQuoteMachine({ quote: async () => { calls++; return quoteResult(1) } })
  await m.request({ ...state, productId: "ecommerce_mailer_box" }, 500)
  assert.equal(calls, 0)
  assert.equal(m.state().status, "quote")
})

test("server errors map to named kinds", async () => {
  const failing = (message: string) =>
    createFlowQuoteMachine({ quote: async () => { throw new Error(message) } })
  const moq = failing('Minimum order quantity for "Custom Mailer Box" is 30')
  await moq.request(state, 10)
  assert.deepEqual(moq.state(), { status: "error", kind: "belowMoq" })
  const range = failing("Dimensions outside the allowed range for this product (length between 2 and 60 cm)")
  await range.request(state, 500)
  assert.deepEqual(range.state(), { status: "error", kind: "outOfRange" })
  // The production contract: the client throws ApiClientError carrying the backend sentence on .serverMessage.
  const qr = createFlowQuoteMachine({ quote: async () => { throw new ApiClientError(400, "VALIDATION_ERROR", "This product is priced on request. Contact us for a quote.", "QUOTE_REQUIRED: No product-specific rates exist for this product") } })
  await qr.request(state, 500)
  assert.equal(qr.state().status, "quote")
  // A plain Error whose message merely starts with the token is NOT a quote signal.
  const plain = failing("QUOTE_REQUIRED: No product-specific rates exist for this product")
  await plain.request(state, 500)
  assert.deepEqual(plain.state(), { status: "error", kind: "unavailable" })
  const down = failing("Failed to fetch")
  await down.request(state, 500)
  assert.deepEqual(down.state(), { status: "error", kind: "unavailable" })
})

test("a non-EGP quote is treated as unavailable, never displayed", async () => {
  const m = createFlowQuoteMachine({ quote: async () => quoteResult(1000, "USD") })
  await m.request(state, 500)
  assert.deepEqual(m.state(), { status: "error", kind: "unavailable" })
})

test("a stale response cannot overwrite a newer request", async () => {
  const resolvers: Array<(q: CatalogQuote) => void> = []
  const m = createFlowQuoteMachine({
    quote: () => new Promise<CatalogQuote>((r) => resolvers.push(r)),
  })
  const first = m.request(state, 500)
  const second = m.request(state, 600)
  resolvers[1](quoteResult(2222)) // the newer request answers first
  await second
  const afterNewer = m.state()
  assert.equal(afterNewer.status, "priced")
  if (afterNewer.status === "priced") assert.equal(afterNewer.quote.totalPrice, 2222)
  resolvers[0](quoteResult(1111)) // the stale answer arrives late
  await first
  const afterStale = m.state()
  if (afterStale.status === "priced") assert.equal(afterStale.quote.totalPrice, 2222)
})

test("a disabled machine never calls and stays idle (the flag-off pin)", async () => {
  let calls = 0
  const m = createFlowQuoteMachine({ quote: async () => { calls++; return quoteResult(1) }, enabled: false })
  await m.request(state, 500)
  assert.equal(calls, 0)
  assert.equal(m.state().status, "idle")
})
