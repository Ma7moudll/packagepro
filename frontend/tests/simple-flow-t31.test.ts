// Batch T31 — the simple editor flow prototype
// (logic layer). Pins:
// - the guided path is exactly product → size →
//   material → artwork → summary;
// - every label exists in English and Arabic;
// - the material step offers exactly kraft brown,
//   white (imported) and white (Egyptian), with
//   pairwise-distinct prototype looks;
// - templates are apply-only: the module exposes no
//   way to create, edit or delete a template, and
//   applying one sets product, size and material
//   from the template record;
// - template dimensions match the catalogue's own
//   default dimensions for their product;
// - the summary never invents a price: with no
//   approved price data it is "quote on request".

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

import * as flow from "../lib/editor/simple-flow.ts"

function catalogueDefaults(): Map<string, { length: number; width: number; height: number }> {
  const src = readFileSync(new URL("../lib/editor/data/products-data.ts", import.meta.url), "utf8")
  const start = src.indexOf("export const PRODUCTS")
  const body = src.slice(start, src.indexOf("\n]", start))
  const map = new Map<string, { length: number; width: number; height: number }>()
  for (const block of body.split(/\n  \{/).slice(1)) {
    const id = /id: "([a-z0-9_]+)"/.exec(block)?.[1]
    const dims = /defaultDimensions: \{ length: (\d+), width: (\d+), height: (\d+) \}/.exec(block)
    if (id && dims) map.set(id, { length: +dims[1], width: +dims[2], height: +dims[3] })
  }
  return map
}

test("the guided path is product, size, material, artwork, summary — in that order", () => {
  assert.deepEqual(flow.FLOW_STEPS.map((s) => s.id), ["product", "size", "material", "artwork", "summary"])
})

test("every label is present in English and Arabic", () => {
  for (const [key, label] of Object.entries(flow.FLOW_LABELS)) {
    assert.ok(label.en.length > 0, `${key} has an English label`)
    assert.ok(label.ar.length > 0, `${key} has an Arabic label`)
  }
  for (const step of flow.FLOW_STEPS) {
    assert.ok(step.label.en && step.label.ar, `step ${step.id} is labelled in both languages`)
  }
  for (const m of flow.FLOW_MATERIALS) {
    assert.ok(m.label.en && m.label.ar, `material ${m.code} is labelled in both languages`)
  }
})

test("the material step offers kraft, imported white and Egyptian white with distinct prototype looks", () => {
  assert.deepEqual(
    flow.FLOW_MATERIALS.map((m) => m.code),
    ["cardboard-kraft", "cardboard-white", "egyptian-white"],
  )
  const bases = flow.FLOW_MATERIALS.map((m) => m.look.base)
  assert.equal(new Set(bases).size, 3, "the three looks are pairwise distinct")
  for (const m of flow.FLOW_MATERIALS) assert.equal(m.prototype, true)
})

test("templates are apply-only: no create, edit or delete exists in the module", () => {
  const exported = Object.keys(flow)
  for (const name of exported) {
    assert.ok(
      !/template/i.test(name) || name === "applyTemplate" || name === "FLOW_TEMPLATES",
      `unexpected template export: ${name}`,
    )
    assert.ok(
      !/^(create|edit|delete|remove|save|update)Template/i.test(name),
      `unexpected template-writing export: ${name}`,
    )
  }
  assert.equal(typeof flow.applyTemplate, "function")
})

test("applying a template sets product, size and material from the template record", () => {
  const before = flow.createFlowState({ id: "mailer_box", defaultDimensions: { length: 265, width: 195, height: 60 } })
  const t = flow.FLOW_TEMPLATES[1]
  const after = flow.applyTemplate(before, t.id)
  assert.equal(after.productId, t.productId)
  assert.deepEqual(after.dimensions, t.dimensions)
  assert.equal(after.materialCode, t.materialCode)
  assert.equal(after.templateId, t.id)
})

test("template dimensions match the catalogue defaults for their product", () => {
  const defaults = catalogueDefaults()
  assert.ok(flow.FLOW_TEMPLATES.length >= 2)
  for (const t of flow.FLOW_TEMPLATES) {
    assert.deepEqual(t.dimensions, defaults.get(t.productId), `${t.id} uses the catalogue defaults`)
    assert.ok(flow.FLOW_MATERIALS.some((m) => m.code === t.materialCode), `${t.id} uses a flow material`)
  }
})

test("the summary price is a quote request unless approved price data exists", () => {
  assert.equal(flow.priceFor(undefined), null)
  assert.equal(flow.priceFor({}), null)
  assert.equal(flow.priceFor({ priceFrom: 12.5 }), 12.5)
  const label = flow.summaryPriceLabel(undefined)
  assert.equal(label.en, flow.FLOW_LABELS.quoteOnRequest.en)
  assert.equal(label.ar, flow.FLOW_LABELS.quoteOnRequest.ar)
})

test("selecting a product resets the size to that product's defaults", () => {
  const s0 = flow.createFlowState({ id: "mailer_box", defaultDimensions: { length: 265, width: 195, height: 60 } })
  const s1 = flow.setDimension(s0, "length", 999)
  assert.equal(s1.dimensions.length, 999)
  const s2 = flow.selectProduct(s1, { id: "folding_carton", defaultDimensions: { length: 100, width: 80, height: 120 } })
  assert.deepEqual(s2.dimensions, { length: 100, width: 80, height: 120 })
  assert.equal(s2.templateId, undefined)
})
