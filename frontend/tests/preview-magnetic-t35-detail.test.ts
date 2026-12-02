// Batch T35, step 43 — magnetic rigid detail pins
// (source-level; BoxModels.tsx cannot be imported
// under the node strip-types runner). The detail lives
// inside RigidBox, gated on the product type being one
// of the magnetic three, so every other rigid product
// renders exactly as before; the magnetic three only
// route to RigidBox at all behind the batch T25
// magnetic preview flag (default off).

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const box = readFileSync(new URL("../components/design-editor/models/BoxModels.tsx", import.meta.url), "utf8")
const coverage = readFileSync(new URL("../lib/editor/product-preview-coverage.ts", import.meta.url), "utf8")
const rigid = box.slice(box.indexOf("export function RigidBox"), box.indexOf("export function GiftBox"))

test("the magnetic set in the model matches the coverage set (underscore vs hyphen ids)", () => {
  const coverageSet = /MAGNETIC_RIGID_PRODUCTS=\[([^\]]+)\]/.exec(coverage)![1]
  const modelSet = /MAGNETIC_RIGID_TYPES=\[([^\]]+)\]/.exec(box)![1]
  const norm = (raw: string) => raw.split(",").map((x) => x.trim().replace(/["']/g, "").replace(/-/g, "_")).sort()
  assert.deepEqual(norm(modelSet), norm(coverageSet))
  assert.match(rigid, /const isMagnetic=MAGNETIC_RIGID_TYPES\.includes\(props\.type\)/)
})

test("magnet discs sit on the base rim and under the lid top, inside magnetic blocks only", () => {
  assert.equal((rigid.match(/\{isMagnetic&&<>/g) ?? []).length, 2, "one gated block on the base, one in the lid group")
  assert.equal((rigid.match(/cylinderGeometry args=\{\[0\.014,0\.014,0\.005,20\]\}/g) ?? []).length, 2, "one disc element per block, each mapped over [-1, 1] — two base discs and two lid discs when rendered")
  assert.equal((rigid.match(/\[-1,1\]\.map\(side=>\{const x=side\*/g) ?? []).length, 2, "both disc elements are the two-sided map")
  assert.match(rigid, /metalness:\.9/)
  assert.match(rigid, /position=\{\[x,bh-b\*\.25,w\/2-b\*1\.3\]\}/)
  assert.match(rigid, /position=\{\[x,lh-b\*\.3,\(w\+over\)\/2-b\*2\.2\]\}/)
})

test("the header states the scope plainly: magnets modelled, hinge not (the lid lifts in this model)", () => {
  assert.match(rigid, /prototype detail/i)
  assert.match(rigid, /hinge is not modelled/i)
  assert.match(rigid, /lid lifts/i)
})
