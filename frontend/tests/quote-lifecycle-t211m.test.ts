// Batch T211m — roadmap step 2 (T205m §5.3.2): the managed-
// sourcing quote lifecycle's frontend surface. The pure
// helpers (behaviour) and the wiring (source pins). The
// products, costs and margins in this file are fixtures, not
// business data. The last legs pin the boundary the step must
// hold: the request snapshot carries a configuration, never a
// price, and the customer-facing modules contain no cost or
// margin field.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
  composeDraftToBody,
  composeDraftTotals,
  customerCanRespond,
  quoteStatusLabel,
  requestStatusLabel,
  validateComposeDraft,
  type ComposeDraft,
} from "../lib/quotes/lifecycle.ts"
import {
  buildEditorQuoteRequestBody,
  buildFlowQuoteRequestBody,
} from "../lib/editor/quote-request.ts"

test("status labels read in both languages for every lifecycle state", () => {
  assert.equal(requestStatusLabel("REQUESTED", "en"), "Requested")
  assert.equal(requestStatusLabel("IN_REVIEW", "en"), "In review")
  assert.equal(requestStatusLabel("QUOTED", "en"), "Quoted")
  assert.equal(requestStatusLabel("ACCEPTED", "en"), "Accepted")
  assert.equal(requestStatusLabel("DECLINED", "en"), "Declined")
  assert.equal(requestStatusLabel("EXPIRED", "en"), "Expired")
  assert.equal(quoteStatusLabel("DRAFT", "en"), "Draft")
  assert.equal(quoteStatusLabel("ISSUED", "en"), "Issued")
  // Arabic strings are suggestions for Mahmoud's review.
  assert.equal(requestStatusLabel("QUOTED", "ar"), "تم إرسال عرض السعر")
  assert.equal(quoteStatusLabel("ISSUED", "ar"), "مُصدر")
  // An unknown status falls back to the raw value, never a guess.
  assert.equal(requestStatusLabel("SOMETHING_ELSE", "en"), "SOMETHING_ELSE")
})

test("the customer can respond only to an issued quote on a quoted request", () => {
  assert.equal(customerCanRespond("QUOTED", "ISSUED"), true)
  assert.equal(customerCanRespond("QUOTED", "DRAFT"), false)
  assert.equal(customerCanRespond("IN_REVIEW", null), false)
  assert.equal(customerCanRespond("ACCEPTED", "ACCEPTED"), false)
  assert.equal(customerCanRespond("EXPIRED", "EXPIRED"), false)
})

const editorCore = {
  model: {
    type: "mailer_box",
    dimensions: { length: 400, width: 300, height: 200 },
    material: "corrugated-kraft",
    printCoverage: "both",
    finishing: "matte",
    lamination: "none",
    adhesiveStrip: "none",
    quantity: 100,
  },
  layers: [{ raisedPrint: { text: "Logo", method: "unspecified" } }],
  product: { id: "prod-1", slug: "custom-corrugated-box", name: "Fixture Box", type: "box" },
  productConfig: {
    selectedMaterial: "corrugated-kraft",
    selectedFinish: "matte",
    quantity: 100,
  },
  designId: "design-a",
  sessionId: "sess-a",
} as never

test("the editor snapshot carries the configuration as designed — and no price anywhere", () => {
  const body = buildEditorQuoteRequestBody(editorCore, 100)
  assert.equal(body.productId, "prod-1")
  assert.equal(body.productSlug, "custom-corrugated-box")
  assert.equal(body.designId, "design-a")
  assert.equal(body.sessionId, "sess-a")
  assert.equal(body.quantity, 100)
  const configuration = body.configuration as Record<string, any>
  assert.deepEqual(configuration.dimensions, { length: 400, width: 300, height: 200, unit: "mm" })
  assert.equal(configuration.material, "corrugated-kraft")
  assert.equal(configuration.specification.printCoverage, "both")
  assert.equal(configuration.specification.raisedPrintRequested, true)
  assert.equal(configuration.options.selectedMaterial, "corrugated-kraft")
  // The numeric productConfig quantity is not an option string
  // and is not carried as one.
  assert.equal(configuration.options.quantity, undefined)
  const serialized = JSON.stringify(body)
  for (const forbidden of ["unitPrice", "totalPrice", "marginRate", "unitCost", "\"price\""]) {
    assert.ok(!serialized.includes(forbidden), `snapshot must not contain ${forbidden}`)
  }
})

test("the flow snapshot resolves the product and carries the flow's selections", () => {
  const body = buildFlowQuoteRequestBody({
    productId: "mailer_box",
    quantity: 250,
    dimensions: { length: 300, width: 200, height: 100 },
    materialCode: "cardboard-kraft",
    printSide: "both",
    artworkNote: "",
  } as never)
  assert.ok(body)
  assert.equal(body.quantity, 250)
  assert.equal(body.productSlug, "custom-mailer-box")
  const configuration = body.configuration as Record<string, any>
  assert.equal(configuration.source, "simple-flow")
  assert.equal(configuration.specification.printSide, "both")
  assert.ok(configuration.material.editorCode)
  // An unresolvable product is refused, never guessed.
  assert.equal(
    buildFlowQuoteRequestBody({
      productId: "no-such-product",
      quantity: 10,
      dimensions: { length: 100, width: 100, height: 100 },
      materialCode: "cardboard-kraft",
      printSide: "outside",
      artworkNote: "",
    } as never),
    null,
  )
})

const validDraft: ComposeDraft = {
  lines: [
    { label: "Board and print", quantity: "100", unitCost: "13.73" },
    { label: "Setup", quantity: "1", unitCost: "250" },
  ],
  marginRate: "0.4173",
  validUntil: "2027-01-01T00:00",
  termsBasis: "",
  termsPercent: "",
  termsFixedAmount: "",
  termsNote: "",
}

test("a complete compose draft validates; each broken rule is refused with its reason", () => {
  assert.equal(validateComposeDraft(validDraft), null)
  assert.match(validateComposeDraft({ ...validDraft, lines: [] }) ?? "", /1 to 50 cost lines/)
  assert.match(validateComposeDraft({ ...validDraft, lines: [{ label: "", quantity: "1", unitCost: "1" }] }) ?? "", /label/)
  assert.match(validateComposeDraft({ ...validDraft, lines: [{ label: "x", quantity: "0", unitCost: "1" }] }) ?? "", /quantity must be a positive integer/)
  assert.match(validateComposeDraft({ ...validDraft, lines: [{ label: "x", quantity: "1", unitCost: "1.234" }] }) ?? "", /unitCost may have at most 2 decimal places/)
  assert.match(validateComposeDraft({ ...validDraft, lines: [{ label: "x", quantity: "1", unitCost: "-1" }] }) ?? "", /unitCost must be a number/)
  assert.match(validateComposeDraft({ ...validDraft, marginRate: "" }) ?? "", /marginRate must be a number/)
  assert.match(validateComposeDraft({ ...validDraft, marginRate: "0.12345" }) ?? "", /marginRate may have at most 4 decimal places/)
  assert.match(validateComposeDraft({ ...validDraft, validUntil: "" }) ?? "", /validUntil is required/)
})

test("stage 4.1: compose draft payment-terms validation (note alone is never terms)", () => {
  assert.equal(validateComposeDraft({ ...validDraft, termsBasis: "percent_of_total", termsPercent: "50" }), null)
  assert.equal(validateComposeDraft({ ...validDraft, termsBasis: "percent_of_total", termsPercent: "100", termsNote: "balance on delivery" }), null)
  assert.equal(validateComposeDraft({ ...validDraft, termsBasis: "fixed_amount", termsFixedAmount: "250.50" }), null)
  assert.match(validateComposeDraft({ ...validDraft, termsNote: "pay something later" }) ?? "", /cannot stand alone/)
  assert.match(validateComposeDraft({ ...validDraft, termsBasis: "percent_of_total", termsPercent: "0" }) ?? "", /\(0, 100\]/)
  assert.match(validateComposeDraft({ ...validDraft, termsBasis: "percent_of_total", termsPercent: "100.5" }) ?? "", /\(0, 100\]/)
  assert.match(validateComposeDraft({ ...validDraft, termsBasis: "fixed_amount", termsFixedAmount: "0" }) ?? "", /greater than 0/)
  const body = composeDraftToBody({ ...validDraft, termsBasis: "percent_of_total", termsPercent: "50", termsNote: "balance on delivery" })
  assert.deepEqual(body.paymentTerms, { basis: "percent_of_total", percent: 50, note: "balance on delivery" })
  assert.equal(composeDraftToBody(validDraft).paymentTerms, null)
})

test("the compose preview arithmetic matches the backend's composition exactly", () => {
  // The same fixture figures as the backend harness leg Q5:
  // 100 × 13.73 + 1 × 250 = 1623.00; margin 0.4173 → 677.28;
  // total 2300.28; unit over the requested 100 → 23.00.
  assert.deepEqual(composeDraftTotals(validDraft, 100), {
    subtotal: 1623,
    marginAmount: 677.28,
    totalPrice: 2300.28,
    unitPrice: 23,
  })
  assert.equal(composeDraftTotals({ ...validDraft, marginRate: "" }, 100), null)
  const body = composeDraftToBody(validDraft)
  assert.equal(body.marginRate, 0.4173)
  assert.equal(body.lineItems[0].unitCost, 13.73)
  assert.equal(body.validUntil, new Date("2027-01-01T00:00").toISOString())
})

test("wiring: the refusal surfaces offer the request path and the pages are mounted", () => {
  const pricePanel = readFileSync(new URL("../components/editor/panels/PriceCalculator.tsx", import.meta.url), "utf8")
  assert.match(pricePanel, /RequestQuoteAction/)
  assert.match(pricePanel, /buildEditorQuoteRequestBody\(pricing\.core, quantity\)/)
  const addToCart = readFileSync(new URL("../components/design-editor/checkout/AddToCart.tsx", import.meta.url), "utf8")
  assert.match(addToCart, /RequestQuoteAction/)
  const flow = readFileSync(new URL("../components/editor/simple/SimpleEditorFlow.tsx", import.meta.url), "utf8")
  assert.match(flow, /quote\.status === "quote"/)
  assert.match(flow, /buildFlowQuoteRequestBody\(state\)/)
  const sidebar = readFileSync(new URL("../components/customer/sidebar.tsx", import.meta.url), "utf8")
  assert.match(sidebar, /href: "\/quotes"/)
  const adminPage = readFileSync(new URL("../app/admin/quotes/page.tsx", import.meta.url), "utf8")
  assert.match(adminPage, /adminQuotesApi\.list/)
  assert.match(adminPage, /QuoteRequestDetail/)
  const api = readFileSync(new URL("../lib/api/quotes.ts", import.meta.url), "utf8")
  for (const fragment of ["/quotes/requests", "/admin/quote-requests", "begin-review", "/accept", "/decline", "/quotes/${quoteId}/issue"]) {
    assert.ok(api.includes(fragment), `quotes api must carry ${fragment}`)
  }
})

test("boundary: the customer-facing quote modules carry no cost or margin field", () => {
  // The customer list/detail pages and the request action render
  // only the customer projection. The composition internals
  // (lineItems / marginRate / unitCost / internalNotes) may
  // appear in the admin detail component and the shared API
  // types — never in a customer surface.
  for (const rel of [
    "../app/(customer)/quotes/page.tsx",
    "../app/(customer)/quotes/[id]/page.tsx",
    "../components/editor/RequestQuoteAction.tsx",
  ]) {
    const source = readFileSync(new URL(rel, import.meta.url), "utf8")
    for (const forbidden of ["lineItems", "marginRate", "unitCost", "internalNotes", "subtotal"]) {
      assert.ok(!source.includes(forbidden), `${rel} must not reference ${forbidden}`)
    }
  }
})
