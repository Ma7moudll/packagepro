/**
 * Quote-required detection uses the structured backend contract (reason QUOTE_REQUIRED on the
 * VALIDATION_ERROR envelope), never the display text. Exercised through the REAL api client
 * (the cart add/update calls use the same request function) with the backend envelope stubbed,
 * then through mappedErrorText (cart store / quote panel) and the real flow-quote machine.
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { ApiClientError, apiPost, apiPatch, mappedErrorText } from "../lib/api/client.ts"
import { createFlowQuoteMachine } from "../lib/editor/flow-quote-machine.ts"
import { createFlowState } from "../lib/editor/simple-flow.ts"

const EN = "This product is priced on request. Contact us for a quote."
const AR = "هذا المنتج يُسعَّر عند الطلب. تواصل معنا لطلب عرض سعر."

function withEnv<T>(status: number, body: unknown, lang: "en" | "ar", fn: () => Promise<T>) {
  const g = globalThis as Record<string, unknown>
  const f = globalThis.fetch, ls = g.localStorage
  globalThis.fetch = (async () => ({ ok: false, status, json: async () => body })) as never
  g.localStorage = { getItem: (k: string) => (k === "language" ? lang : null) }
  return fn().finally(() => { globalThis.fetch = f; if (ls === undefined) delete g.localStorage; else g.localStorage = ls })
}
async function fail(call: () => Promise<unknown>): Promise<ApiClientError> {
  try { await call() } catch (e) { assert.ok(e instanceof ApiClientError); return e }
  throw new Error("did not throw")
}

// The envelope the backend sends for the cart gate (cart.service -> assertSpecificationPriced).
const CART_GATE = { success: false, error: "VALIDATION_ERROR", reason: "QUOTE_REQUIRED", message: "QUOTE_REQUIRED: Custom material, handle, coating, ink or selective relief specifications need an approved quote before ordering" }

for (const [name, call] of [
  ["cart add", () => apiPost("/cart/items", { quantity: 1 })],
  ["cart update", () => apiPatch("/cart/items/x", { quantity: 2 })],
] as const) {
  test(`${name}: quote-required shows the translated row (EN/AR), no raw sentence or token`, async () => {
    for (const [lang, want] of [["en", EN], ["ar", AR]] as const) {
      const e = await withEnv(400, CART_GATE, lang, () => fail(call))
      assert.equal(e.reason, "QUOTE_REQUIRED")
      assert.equal(mappedErrorText(e), want)
      assert.ok(!e.message.includes("QUOTE_REQUIRED") && !e.message.includes("approved quote before"))
    }
  })
}

test("older backend with no reason: fixed prefix on the server sentence still maps to the row", async () => {
  const { reason: _r, ...old } = CART_GATE
  const e = await withEnv(400, old, "en", () => fail(() => apiPost("/cart/items", {})))
  assert.equal(e.message, EN)
})

test("ordinary errors never become quote-required (token mid-sentence, other reasons, other codes)", async () => {
  const cases: Array<[number, unknown]> = [
    [400, { success: false, error: "VALIDATION_ERROR", message: "Please mention QUOTE_REQUIRED in the note" }],
    [400, { success: false, error: "VALIDATION_ERROR", reason: "MOQ_NOT_MET", message: "Minimum order quantity is 30" }],
    [400, { success: false, error: "VALIDATION_ERROR", message: "Pricing check failed" }],
    [500, { success: false, error: "INTERNAL_ERROR", message: "boom" }],
  ]
  for (const [status, body] of cases) {
    const e = await withEnv(status, body, "en", () => fail(() => apiPost("/cart/items", {})))
    assert.notEqual(e.message, EN)
    assert.notEqual(e.reason, "QUOTE_REQUIRED")
  }
})

const flow = () => createFlowState({ id: "mailer_box", defaultDimensions: { length: 265, width: 195, height: 60 } })
async function machineState(call: () => Promise<unknown>, lang: "en" | "ar" = "en") {
  // The machine receives the REAL thrown ApiClientError (its .message is the translated display text).
  const e = await withEnv(400, (call as unknown as { body: unknown }).body, lang, () => fail(call))
  const m = createFlowQuoteMachine({ quote: async () => { throw e } })
  const s = flow(); await m.request(s, s.quantity)
  return m.state()
}
const call = (body: unknown) => Object.assign(() => apiPost("/catalog/x/quote", {}), { body })

test("editor flow: reason QUOTE_REQUIRED (pricing envelope) -> quote state, in both languages", async () => {
  const body = { success: false, error: "VALIDATION_ERROR", reason: "QUOTE_REQUIRED", message: "QUOTE_REQUIRED: No product-specific rates exist for this product" }
  assert.deepEqual(await machineState(call(body), "en"), { status: "quote" })
  assert.deepEqual(await machineState(call(body), "ar"), { status: "quote" })
})
test("editor flow: older backend (prefix only) -> quote; ordinary errors -> their own kinds, never quote", async () => {
  assert.deepEqual(await machineState(call({ success: false, error: "VALIDATION_ERROR", message: "QUOTE_REQUIRED: x" })), { status: "quote" })
  assert.deepEqual(await machineState(call({ success: false, error: "VALIDATION_ERROR", message: "Please mention QUOTE_REQUIRED here" })), { status: "error", kind: "unavailable" })
  assert.deepEqual(await machineState(call({ success: false, error: "VALIDATION_ERROR", reason: "MOQ_NOT_MET", message: "m" })), { status: "error", kind: "belowMoq" })
  assert.deepEqual(await machineState(call({ success: false, error: "INTERNAL_ERROR", message: "boom" })), { status: "error", kind: "unavailable" })
})
test("editor flow: a display message that merely contains the token (no reason, ordinary server text) is NOT quote", async () => {
  const e = new ApiClientError(400, "VALIDATION_ERROR", "contains QUOTE_REQUIRED in display text", "Pricing check failed")
  const m = createFlowQuoteMachine({ quote: async () => { throw e } })
  const s = flow(); await m.request(s, s.quantity)
  assert.deepEqual(m.state(), { status: "error", kind: "unavailable" })
})

test("a plain Error (network failure, parse error) never classifies as quote, even if its text starts with the token", async () => {
  for (const err of [new TypeError("Failed to fetch"), new SyntaxError("Unexpected token <"), new Error("QUOTE_REQUIRED: spoofed")]) {
    const m = createFlowQuoteMachine({ quote: async () => { throw err } })
    const s = flow(); await m.request(s, s.quantity)
    assert.deepEqual(m.state(), { status: "error", kind: "unavailable" })
  }
})

test("display-only prefix negative controls: an error object whose display message starts with the token but has no reason and no serverMessage is NOT quote", async () => {
  const objs: unknown[] = [
    Object.assign(new Error("QUOTE_REQUIRED: display only"), { status: 400 }),
    { message: "QUOTE_REQUIRED: display only" },
    new ApiClientError(400, "VALIDATION_ERROR", "QUOTE_REQUIRED: display only"),
    new ApiClientError(400, "VALIDATION_ERROR", "QUOTE_REQUIRED: display only", "Pricing check failed"),
  ]
  for (const err of objs) {
    const m = createFlowQuoteMachine({ quote: async () => { throw err } })
    const s = flow(); await m.request(s, s.quantity)
    assert.deepEqual(m.state(), { status: "error", kind: "unavailable" })
  }
})

test("the typed FlowQuoteRequired path still lands in quote without any network call", async () => {
  let calls = 0
  const m = createFlowQuoteMachine({ quote: async () => { calls++; throw new Error("unreachable") } })
  const s = { ...flow(), productId: "ecommerce_mailer_box" }
  await m.request(s, 500)
  assert.equal(calls, 0); assert.equal(m.state().status, "quote")
})
