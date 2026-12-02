// Batch T36, step 49 — pillow seam pins. PillowShape
// (CurvedProducts.tsx) gains an end-seal band at each
// end, following the pinched end ring. Flag-off
// identity is behavioural and already pinned by the
// coverage suite (the pillow family is routed only
// with its flag on). The geometry lives in a .tsx file
// the strip-types runner cannot import, so these pins
// are source-level by necessity.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const curved = readFileSync(new URL("../components/design-editor/models/CurvedProducts.tsx", import.meta.url), "utf8")
const start = curved.indexOf("export function PillowShape")
const end = curved.indexOf("export function", start + 10)
const shape = curved.slice(start, end)

test("a seam band follows each pinched end ring", () => {
  assert.match(shape, /CatmullRomCurve3/)
  assert.match(shape, /TubeGeometry\(new THREE\.CatmullRomCurve3\(pts,true\),32,0\.0075,6,true\)/)
  assert.match(shape, /\{-1,1\}|seal\(-1\)|seal\(1\)|\[-1,1\]\.map/)
})

test("the header states the bands are drawn and the pinch stays a convention", () => {
  assert.match(shape, /end seals are now drawn as seam bands/i)
  assert.match(shape, /pinch profile\n \/\/ itself remains/)
})
