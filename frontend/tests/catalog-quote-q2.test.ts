import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
  prepareCatalogQuote,
  normalizeCatalogQuote,
  requestCatalogQuote,
  requestEditorPriceQuote,
  isQuoteRequiredError,
} from "../lib/editor/catalog-quote.ts"
import { preparePresetQuote, PresetQuoteRequired } from "../lib/editor/preset-catalog-quote.ts"
import { API_BASE } from "../lib/api/client.ts"

// Q2 — instant price through the real pricing path, SURFACE ONLY.
//
// The business rule (T205m model map): POST /catalog/:slug/quote
// (backend catalog.routes.ts:16 -> pricingService.quoteCatalog)
// prices instantly ONLY for configurations that have a configured
// price basis — today 8 of 55 products. The editor surface resolved
// a number only through the strict mailer-preset bridge
// (preparePresetQuote refuses every non-mailer type and every
// non-preset dimension), so a priced-basis configuration — e.g. a
// shipping box at a custom size inside the path's own dimension
// range — showed "Quote required" even though the real path prices
// it. Q2 widens the SURFACE to the real path for configurations
// that already have a basis. It must NOT widen the PRICED SET: a
// configuration the real path cannot price keeps the QUOTE_REQUIRED
// refusal, and no number is ever invented, interpolated or computed
// client-side (the frontend never adds tax: the server path's
// breakdown carries its own VAT line via getEffectiveTaxRate).
//
// On the base tree lib/editor/catalog-quote.ts does not exist, so
// the import itself fails first; the first leg below runs against
// the base's own bridge and records the symptom behaviourally.
//
// Leg kinds, labelled honestly: prepare/normalize legs are pure
// behaviour legs over fixtures that mirror the backend seed
// (backend/prisma/seed.ts prod-shipping-box: moq 30, sizeUnit cm,
// min 10x10x5 cm, max 120x80x80 cm; options material/printColors/
// finish) and the endpoint's real response shape (public breakdown
// {subtotal, discountApplied, tax, taxRate, shippingEstimate,
// total} — pricing.service.ts publicBreakdown). The request and
// hook legs are BEHAVIOUR legs exercised through the real
// catalogApi/apiClient code with a stubbed global fetch (the repo's
// convention). No backend runs in this sandbox, so the live
// round-trip is UNVERIFIED; these legs pin the frontend's request
// shape and its handling of every documented response state.

// --- fixtures ------------------------------------------------------

// A shipping-box design as the editor holds it after EditorConfig
// init (variant = the seeded "m" preset, 400x300x250 mm) followed
// by a dimension edit to a custom height (200 mm) — a configuration
// with a configured price basis that the preset bridge refuses.
const shippingCore: any = {
  model: {
    type: "shipping_box",
    dimensions: { length: 400, width: 300, height: 200 },
    material: "corrugated-kraft",
    quantity: 100,
    printCoverage: "outside",
    colorVariant: "one_colour",
    finishing: "none",
    lamination: "none",
    adhesiveStrip: "none",
    fluteType: "E",
  },
  layers: [],
  product: { id: "prod-shipping-box", slug: "custom-shipping-box" },
  productConfig: {
    variantId: "var-shipping-m",
    sku: "ship-m",
    selectedSize: "m",
    selectedMaterial: "corrugated-kraft",
  },
}

const shippingDetail: any = {
  id: "prod-shipping-box",
  slug: "custom-shipping-box",
  moq: 30,
  readiness: { pricing: "estimated" },
  sizeUnit: "cm",
  baseSizes: [
    { code: "s", length: 25, width: 20, height: 15 },
    { code: "m", length: 40, width: 30, height: 25 },
    { code: "l", length: 60, width: 40, height: 40 },
    { code: "xl", length: 80, width: 60, height: 60 },
  ],
  variants: [
    {
      id: "var-shipping-m", sku: "ship-m", sizeCode: "m",
      materialCode: "corrugated-kraft", printMode: "none",
      printSides: "outside_only", finish: "none",
      dimensions: { length: 40, width: 30, height: 25, unit: "cm" },
    },
  ],
  options: [
    {
      key: "material", label: "Material", control: "select", required: true,
      values: ["cardboard-kraft", "corrugated-kraft", "kraft", "white-kraft"].map((value) => ({ label: value, value, priceType: "per_unit", isDefault: false })),
    },
    {
      key: "printColors", label: "Print colours", control: "select", required: true,
      values: [
        { label: "No print", value: "none", priceType: "per_unit", isDefault: false },
        { label: "1 colour", value: "mono", priceType: "per_unit", isDefault: false },
        { label: "Full colour", value: "full_color", priceType: "per_unit", isDefault: true },
      ],
    },
    {
      key: "finish", label: "Finish", control: "select", required: false,
      values: [
        { label: "None", value: "none", priceType: "per_unit", isDefault: true },
        { label: "Gloss lamination", value: "gloss_lamin", priceType: "per_unit", isDefault: false },
      ],
    },
  ],
}

// The endpoint's real response shape for the configuration above,
// with a NONZERO VAT line exactly as the server path returns it
// (subtotal + tax + shipping = total, the path's own assembly).
const shippingQuoteData: any = {
  product: { id: "prod-shipping-box", slug: "custom-shipping-box", name: "Custom Shipping Box" },
  variant: {
    id: null,
    sku: "box--shipping-box--custom--corrugated-kraft--print-mono--finish-none",
    sizeCode: null,
    dimensions: { length: 400, width: 300, height: 200, unit: "mm" },
    custom: true,
  },
  quantity: 100,
  moq: 30,
  config: [
    { key: "material", label: "Material", value: "corrugated-kraft", optionLabel: "Corrugated Kraft", priceDelta: null, priceType: "per_unit" },
    { key: "printColors", label: "Print colours", value: "mono", optionLabel: "1 colour", priceDelta: 1.2, priceType: "per_unit" },
    { key: "finish", label: "Finish", value: "none", optionLabel: "None", priceDelta: 0, priceType: "per_unit" },
  ],
  material: { code: "corrugated-kraft", name: "Corrugated Kraft", currency: "EGP" },
  breakdown: { subtotal: 1000, discountApplied: 0, tax: 140, taxRate: 0.14, shippingEstimate: 75, total: 1215 },
  totalPrice: 1215,
  unitPrice: 10,
  tiers: [],
}

// Mailer preset fixtures — the same shapes tests/preset-catalog-quote
// pins, reused for the hook-level preset regression leg.
const mailerCore: any = {
  model: { type: "mailer_box", dimensions: { length: 115, width: 70, height: 38 }, material: "kraft", quantity: 30, printCoverage: "outside", colorVariant: "none", finishing: "none", lamination: "none", adhesiveStrip: "none", fluteType: "E" },
  layers: [],
  product: { id: "mailer", slug: "custom-mailer-box" },
  productConfig: { variantId: "v", sku: "sku", selectedSize: "f42", selectedMaterial: "kraft" },
}
const mailerDetail: any = {
  id: "mailer", slug: "custom-mailer-box", moq: 30,
  variants: [{ id: "v", sku: "sku", sizeCode: "f42", materialCode: "kraft", printMode: "none", printSides: "outside_only", finish: "none", dimensions: { length: 11.5, width: 7, height: 3.8, unit: "cm" } }],
  options: ["material", "printColors", "printSides", "finish"].map((key) => ({ key, label: key, control: "select", required: key !== "finish", values: [{ label: "x", value: ({ material: "kraft", printColors: "none", printSides: "outside_only", finish: "none" } as any)[key], priceType: "per_unit", isDefault: key === "finish" }] })),
}
const mailerQuoteData: any = {
  product: { id: "mailer" },
  variant: { id: "v", sku: "sku", dimensions: mailerDetail.variants[0].dimensions },
  quantity: 30, config: [], material: { code: "kraft", currency: "EGP" },
  breakdown: { subtotal: 334.99, tax: 0, shippingEstimate: 75, total: 409.99 }, totalPrice: 409.99332,
}

// --- transport stub (repo convention) ------------------------------

function stubFetch(handler: (url: string, init: RequestInit) => Promise<unknown>) {
  const original = globalThis.fetch
  const calls: { url: string; init: RequestInit }[] = []
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return handler(url, init)
  }) as unknown as typeof fetch
  return { calls, restore: () => { globalThis.fetch = original } }
}
function jsonResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

// --- the base symptom ----------------------------------------------

test("base symptom: the preset bridge refuses a priced-basis shipping-box custom size", () => {
  // This leg uses only base code: on the base tree it passes and
  // records WHY the surface showed "Quote required" for a
  // configuration the real path prices. The widening legs below
  // fail on the base (module absent) and pass after Q2.
  assert.throws(() => preparePresetQuote(shippingCore, shippingDetail, 100), PresetQuoteRequired)
})

// --- prepare: the real-path request ---------------------------------

test("prepare: builds the real-path body for a priced-basis custom configuration", () => {
  const prepared = prepareCatalogQuote(shippingCore, shippingDetail, 100)
  assert.equal(prepared.slug, "custom-shipping-box")
  assert.equal(prepared.productId, "prod-shipping-box")
  // The endpoint's contract (catalog.controller.ts quoteSchema):
  // exactly these keys — no variantId (dimensions carry the
  // geometry; a variant would make the server price the preset
  // instead of the designed size) and no taxRate (the route strips
  // caller tax; the rate is the server's configured setting).
  assert.deepEqual(Object.keys(prepared.body).sort(), ["config", "dimensions", "quantity"])
  assert.equal(prepared.body.quantity, 100)
  assert.deepEqual(prepared.body.dimensions, { length: 400, width: 300, height: 200, unit: "mm" })
  // Config: canonical keys for the axes the editor honestly maps,
  // plus the designConfig alias keys the backend resolves
  // (selectedMaterial/selectedFinish/selectedSize). The 'size'
  // canonical key is never sent: geometry travels as dimensions.
  assert.deepEqual(prepared.body.config, {
    selectedMaterial: "corrugated-kraft",
    selectedSize: "m",
    material: "corrugated-kraft",
    printColors: "mono",
  })
  for (const value of Object.values(prepared.body.config)) assert.equal(typeof value, "string")
})

test("prepare: the priced set is not widened — unpriceable configurations still refuse", () => {
  const cases: Array<[string, (c: any, d: any) => void]> = [
    ["product without a price basis (readiness quote_required)", (_c, d) => { d.readiness = { pricing: "quote_required" } }],
    ["detail identity mismatch", (_c, d) => { d.id = "other-product" }],
    ["advanced control the catalogue cannot map (finishing)", (c) => { c.model.finishing = "matte" }],
    ["advanced control the catalogue cannot map (lamination)", (c) => { c.model.lamination = "soft-touch" }],
    ["advanced control the catalogue cannot map (adhesive strip)", (c) => { c.model.adhesiveStrip = "double" }],
    ["advanced control the catalogue cannot map (flute)", (c) => { c.model.fluteType = "B" }],
    ["print mode with no catalogue mapping", (c) => { c.model.colorVariant = "multicolour_premium" }],
    ["material the product does not offer", (c) => { c.model.material = "unobtainium"; c.productConfig.selectedMaterial = "unobtainium" }],
    ["inside print coverage (policy)", (c) => { c.model.printCoverage = "inside" }],
    ["degenerate dimensions", (c) => { c.model.dimensions = { length: 0, width: 300, height: 200 } }],
  ]
  for (const [name, mutate] of cases) {
    const core = structuredClone(shippingCore)
    const detail = structuredClone(shippingDetail)
    mutate(core, detail)
    assert.throws(() => prepareCatalogQuote(core, detail, 100), PresetQuoteRequired, name)
  }
})

test("prepare: a below-minimum quantity is an error, not a refusal and not a price", () => {
  assert.throws(
    () => prepareCatalogQuote(shippingCore, shippingDetail, 29),
    (error: unknown) => error instanceof Error && !(error instanceof PresetQuoteRequired),
  )
  assert.throws(
    () => prepareCatalogQuote(shippingCore, shippingDetail, 100.5),
    (error: unknown) => error instanceof Error && !(error instanceof PresetQuoteRequired),
  )
})

// --- normalize: the server's figures, as returned -------------------

test("normalize: displays the real path's figures including its VAT line", () => {
  const prepared = prepareCatalogQuote(shippingCore, shippingDetail, 100)
  const quote = normalizeCatalogQuote(prepared, structuredClone(shippingQuoteData))
  assert.equal(quote.total, 1215)
  assert.equal(quote.totalPrice, 1215)
  assert.equal(quote.unit, 1215 / 100)
  // Merchandise = subtotal + the server's VAT line (excl. shipping),
  // the same fields the existing surfaces render.
  assert.equal(quote.merchandiseTotal, 1140)
  assert.equal(quote.merchandiseUnit, 11.4)
  // The VAT line flows through as the path returned it — the
  // frontend never computes or adjusts tax itself. (Deliberate
  // difference from the preset bridge, whose tax refusal guards
  // its own cart-parity handoff for mailer presets only.)
  assert.equal(quote.breakdown.tax, 140)
  assert.equal(quote.breakdown.taxRate, 0.14)
  assert.equal(quote.currency, "EGP")
  // Cart handoff identity: the response's own variant identity
  // (custom configuration -> no variant id, synthesized sku).
  assert.equal(quote.prepared.productId, "prod-shipping-box")
  assert.equal(quote.prepared.variantId, undefined)
  assert.equal(quote.prepared.sku, "box--shipping-box--custom--corrugated-kraft--print-mono--finish-none")
  assert.deepEqual(quote.prepared.body, prepared.body)
})

test("normalize: a response that is not this configuration's price is never displayed", () => {
  const prepared = prepareCatalogQuote(shippingCore, shippingDetail, 100)
  const refusals: Array<[string, (d: any) => void]> = [
    ["different product", (d) => { d.product.id = "other" }],
    ["different quantity", (d) => { d.quantity = 101 }],
    ["breakdown does not add up", (d) => { d.breakdown.total += 0.01 }],
    ["resolved config prices a different material than sent", (d) => { d.config.find((o: any) => o.key === "material").value = "kraft" }],
    ["resolved config omits a priced axis that was sent", (d) => { d.config = d.config.filter((o: any) => o.key !== "printColors") }],
  ]
  for (const [name, mutate] of refusals) {
    const data = structuredClone(shippingQuoteData)
    mutate(data)
    assert.throws(() => normalizeCatalogQuote(prepared, data), PresetQuoteRequired, name)
  }
  const errors: Array<[string, (d: any) => void]> = [
    ["non-EGP currency", (d) => { d.material.currency = "USD" }],
    ["negative figure", (d) => { d.breakdown.shippingEstimate = -1 }],
    ["non-finite figure", (d) => { d.breakdown.tax = Number.NaN }],
  ]
  for (const [name, mutate] of errors) {
    const data = structuredClone(shippingQuoteData)
    mutate(data)
    assert.throws(
      () => normalizeCatalogQuote(prepared, data),
      (error: unknown) => error instanceof Error && !(error instanceof PresetQuoteRequired),
      name,
    )
  }
})

// --- request: classification through the real client ----------------

test("request: posts the prepared body to the real endpoint and returns its figures", async () => {
  const stub = stubFetch(async (url, init) => {
    assert.equal(url, `${API_BASE}/catalog/custom-shipping-box/quote`)
    assert.equal(init.method, "POST")
    return jsonResponse(200, { success: true, data: structuredClone(shippingQuoteData) })
  })
  try {
    const quote = await requestCatalogQuote(shippingCore, shippingDetail, 100)
    assert.equal(quote.total, 1215)
    assert.equal(stub.calls.length, 1)
    const sent = JSON.parse(String(stub.calls[0].init.body))
    assert.deepEqual(sent, prepareCatalogQuote(shippingCore, shippingDetail, 100).body)
  } finally {
    stub.restore()
  }
})

test("request: a server QUOTE_REQUIRED answer stays the refusal (reason channel)", async () => {
  const stub = stubFetch(async () =>
    jsonResponse(400, {
      success: false,
      error: "VALIDATION_ERROR",
      message: "QUOTE_REQUIRED: No product-specific rates exist for this product",
      reason: "QUOTE_REQUIRED",
    }),
  )
  try {
    await assert.rejects(() => requestCatalogQuote(shippingCore, shippingDetail, 100), PresetQuoteRequired)
  } finally {
    stub.restore()
  }
})

test("request: a server QUOTE_REQUIRED answer stays the refusal (sentence prefix, older backend)", async () => {
  const stub = stubFetch(async () =>
    jsonResponse(400, {
      success: false,
      error: "VALIDATION_ERROR",
      message: "QUOTE_REQUIRED: Custom material specifications need an approved quote",
    }),
  )
  try {
    await assert.rejects(() => requestCatalogQuote(shippingCore, shippingDetail, 100), PresetQuoteRequired)
  } finally {
    stub.restore()
  }
})

test("request: other server refusals are errors, never the quote refusal and never a number", async () => {
  const stub = stubFetch(async () =>
    jsonResponse(400, {
      success: false,
      error: "VALIDATION_ERROR",
      message: "Minimum order quantity for \"Custom Shipping Box\" is 30",
      reason: "MOQ_NOT_MET",
    }),
  )
  try {
    await assert.rejects(
      () => requestCatalogQuote(shippingCore, shippingDetail, 100),
      (error: unknown) => error instanceof Error && !(error instanceof PresetQuoteRequired),
    )
  } finally {
    stub.restore()
  }
})

test("request: transport failure is the unavailable state — distinct from the refusal", async () => {
  const stub = stubFetch(async () => {
    throw new TypeError("fetch failed")
  })
  try {
    await assert.rejects(
      () => requestCatalogQuote(shippingCore, shippingDetail, 100),
      (error: unknown) => error instanceof TypeError && !(error instanceof PresetQuoteRequired),
    )
  } finally {
    stub.restore()
  }
})

test("classification: only the structured reason or the fixed sentence prefix means quote-required", () => {
  assert.equal(isQuoteRequiredError({ reason: "QUOTE_REQUIRED" }), true)
  assert.equal(isQuoteRequiredError({ serverMessage: "QUOTE_REQUIRED: rates missing" }), true)
  assert.equal(isQuoteRequiredError({ reason: "MOQ_NOT_MET", serverMessage: "Minimum order quantity" }), false)
  assert.equal(isQuoteRequiredError(new TypeError("fetch failed")), false)
  assert.equal(isQuoteRequiredError(new Error("QUOTE_REQUIRED in a plain error is not a signal")), false)
})

// --- the surface itself (the editor's price resolution) -------------
// The resolution is framework-free in catalog-quote.ts (the flow
// quote machine's pattern); the React hook's long-standing entry
// point delegates to it — pinned by the last leg.

test("surface: a priced-basis custom configuration now resolves a number through the editor's price resolution", async () => {
  const stub = stubFetch(async (url, init) => {
    if (url === `${API_BASE}/catalog/custom-shipping-box` && init.method === "GET") {
      return jsonResponse(200, { success: true, data: structuredClone(shippingDetail) })
    }
    if (url === `${API_BASE}/catalog/custom-shipping-box/quote` && init.method === "POST") {
      return jsonResponse(200, { success: true, data: structuredClone(shippingQuoteData) })
    }
    throw new Error(`unexpected call ${init.method} ${url}`)
  })
  try {
    const quote = await requestEditorPriceQuote(shippingCore as never, 100)
    assert.equal(quote.total, 1215)
    assert.equal(quote.unit, 12.15)
    assert.equal(quote.merchandiseUnit, 11.4)
  } finally {
    stub.restore()
  }
})

test("surface: the mailer preset still resolves through the bridge, unchanged", async () => {
  const stub = stubFetch(async (url, init) => {
    if (url === `${API_BASE}/catalog/custom-mailer-box` && init.method === "GET") {
      return jsonResponse(200, { success: true, data: structuredClone(mailerDetail) })
    }
    if (url === `${API_BASE}/catalog/custom-mailer-box/quote` && init.method === "POST") {
      return jsonResponse(200, { success: true, data: structuredClone(mailerQuoteData) })
    }
    throw new Error(`unexpected call ${init.method} ${url}`)
  })
  try {
    const quote = await requestEditorPriceQuote(mailerCore as never, 30)
    assert.equal(quote.total, 409.99)
    // Preset identity is pinned, as before: the bridge's prepared
    // carries the variant the cart handoff orders.
    assert.equal((quote as { prepared: { variantId?: string } }).prepared.variantId, "v")
  } finally {
    stub.restore()
  }
})

test("surface: a product with no price basis refuses before any network call", async () => {
  // envelope: the frontend catalogue marks this product's pricing
  // quote_required, so the policy gate refuses synchronously — the
  // priced set is not widened and no request is fired.
  const core = structuredClone(shippingCore)
  core.model.type = "cotton_bag"
  core.product = { id: "prod-cotton-bag", slug: "custom-cotton-bag" }
  const stub = stubFetch(async () => {
    throw new Error("network must not be touched")
  })
  try {
    await assert.rejects(() => requestEditorPriceQuote(core as never, 100), PresetQuoteRequired)
    assert.equal(stub.calls.length, 0)
  } finally {
    stub.restore()
  }
})

test("wiring (source pin): the preset hook's entry point delegates to this resolution", () => {
  const hook = readFileSync(new URL("../lib/editor/hooks/useEditorPresetQuote.ts", import.meta.url), "utf8")
  assert.match(hook, /requestEditorPriceQuote/)
  assert.match(hook, /return requestEditorPriceQuote\(core,quantity\)/)
  // The hook's own state mapping is untouched: a PresetQuoteRequired
  // still lands in the 'unpriced' (refusal) state, everything else
  // in 'error' (unavailable) — the two stay distinguishable.
  assert.match(hook, /error instanceof PresetQuoteRequired\?'unpriced':'error'/)
})
