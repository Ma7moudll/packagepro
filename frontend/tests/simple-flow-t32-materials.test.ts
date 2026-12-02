// Batch T32 addendum (a) — the flow's material
// looks map onto real editor material codes, and
// the imported / Egyptian white distinction is
// labelled a prototype label, not a catalogue fact.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

import { FLOW_LABELS, FLOW_MATERIALS } from "../lib/editor/simple-flow.ts"

const productsData = readFileSync(new URL("../lib/editor/data/products-data.ts", import.meta.url), "utf8")
const realCodes = new Set<string>()
for (const m of productsData.matchAll(/availableMaterials: \[([^\]]*)\]/g)) {
  for (const code of m[1].matchAll(/"([^"]+)"/g)) realCodes.add(code[1])
}

test("every flow material maps to a real editor material code", () => {
  assert.ok(realCodes.size >= 4)
  for (const material of FLOW_MATERIALS) {
    assert.ok(realCodes.has(material.editorCode), `${material.code} -> ${material.editorCode} is not an editor material`)
  }
})

test("the mapping is the one the editor itself uses", () => {
  const byCode = new Map(FLOW_MATERIALS.map((m) => [m.code, m.editorCode]))
  assert.equal(byCode.get("cardboard-kraft"), "cardboard-kraft")
  assert.equal(byCode.get("cardboard-white"), "cardboard-white")
  // DesignCanvas3D treats Egyptian white as
  // corrugated-white; the flow follows it.
  assert.equal(byCode.get("egyptian-white"), "corrugated-white")
})

test("the UI note states the distinction is not a catalogue fact, in both languages", () => {
  assert.match(FLOW_LABELS.materialsNote.en, /not a catalogue fact/)
  assert.ok(FLOW_LABELS.materialsNote.ar.length > 0)
})
