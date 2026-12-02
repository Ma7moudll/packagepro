// Batch T34 Part 3, step 42 — strip roll detail pins
// (source-level; CurvedProducts.tsx cannot be imported
// under the node strip-types runner). The strip shape
// is only mounted when the batch T25 strip preview
// flag routes to it, so these details live behind the
// same default-off flag.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const src = readFileSync(new URL("../components/design-editor/models/CurvedProducts.tsx", import.meta.url), "utf8")
const shapeStart = src.indexOf("export function StripRollShape")
const shapeEnd = src.indexOf("\nexport function", shapeStart + 10)
const shape = shapeEnd > 0 ? src.slice(shapeStart, shapeEnd) : src.slice(shapeStart)

test("the roll has a hollow core tube instead of flat centre caps", () => {
  assert.match(shape, /core tube/i)
  assert.match(shape, /cylinderGeometry args=\{\[core, core, w \+ 0\.004, 32, 1, true\]\}/)
  assert.match(shape, /side:THREE\.DoubleSide/)
  assert.ok(!/s\*\(w\/2\+.001\)/.test(shape), "the old flat core caps are gone")
})

test("the tail ends in a curl segment, and the header states the convention honestly", () => {
  assert.match(shape, /curl/i)
  assert.match(shape, /Math\.PI\*\.95,Math\.PI\*1\.05/)
  assert.match(shape, /length is not a shape dimension/)
  assert.match(shape, /prototype detail/i)
})
