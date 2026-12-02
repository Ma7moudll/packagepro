// Batch T20 Part 3 — tests for the unwired render
// prototype (lib/dieline-gen/render-prototype.ts):
// caption content, all 55 catalogue products render
// clean through the shared function, and determinism.
// The catalogue product set and dimensions are derived
// from the catalogue module's own source, the same
// extraction the T19 coverage test uses.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { renderWithCaption, renderProduct, PRODUCT_RENDER_TYPES } from "../lib/dieline-gen/render-prototype.ts"

function catalogue(): { id: string; dims: { length: number; width: number; height: number } }[] {
  const src = readFileSync(new URL("../lib/editor/data/products-data.ts", import.meta.url), "utf8")
  const start = src.indexOf("export const PRODUCTS")
  const end = src.indexOf("\n]\n", start)
  const body = src.slice(start, end)
  const out: { id: string; dims: { length: number; width: number; height: number } }[] = []
  for (const block of body.split(/\n  \{\n/)) {
    const id = block.match(/^ {4}id: "([^"]+)"/m)?.[1]
    const d = block.match(/defaultDimensions: \{ length: (\d+), width: (\d+), height: (\d+) \}/)
    if (id && d) out.push({ id, dims: { length: +d[1], width: +d[2], height: +d[3] } })
  }
  return out
}

test("prototype: the render map covers exactly the catalogue products", () => {
  const ids = catalogue().map((p) => p.id)
  assert.ok(ids.length > 0)
  assert.deepEqual(Object.keys(PRODUCT_RENDER_TYPES).sort(), [...ids].sort())
})

test("prototype: all catalogue products render clean through the shared function", () => {
  for (const { id, dims } of catalogue()) {
    const r = renderProduct(id, dims)
    assert.ok(r.svg.startsWith("<svg"), `${id}: svg produced`)
    assert.deepEqual(r.failures, [], `${id}: checkDieline clean`)
    assert.ok(r.caption.startsWith(`${id} — type ${r.dieline.type} —`), `${id}: caption names the product and type`)
  }
})

test("prototype: captions state the recorded fields where present", () => {
  const tape = renderWithCaption("paper_tape", "strip", { length: 1000, width: 50, height: 1, thickness: 1 }, { rollLength: 50000 })
  assert.match(tape.caption, /rollLength 50000/)
  const pad = renderWithCaption("stamp_ink_pad", "footprint", { length: 50, width: 50, height: 1, thickness: 1 }, { bodyHeight: 30 })
  assert.match(pad.caption, /bodyHeight 30/)
  const bag = renderWithCaption("cotton_bag", "sewnbag", { length: 300, width: 400, height: 1, thickness: 1 }, { seamAllowance: 12 })
  assert.match(bag.caption, /seamAllowance 12/)
  const plain = renderWithCaption("cotton_bag", "sewnbag", { length: 300, width: 400, height: 1, thickness: 1 })
  assert.match(plain.caption, /options: defaults/)
  assert.match(plain.caption, /spec 300×400×1 mm, thickness 1 mm/)
})

test("prototype: rendering is deterministic", () => {
  const a = renderProduct("mailer_box", { length: 265, width: 195, height: 60 })
  const b = renderProduct("mailer_box", { length: 265, width: 195, height: 60 })
  assert.equal(a.svg, b.svg)
  assert.equal(a.caption, b.caption)
})
