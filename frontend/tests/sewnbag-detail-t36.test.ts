// Batch T36, step 47 — sewn bag detail pins.
// SewnBagShape (SoftProducts.tsx) gains tote handles
// and a drawstring channel as prototype cues, under
// the existing sewnbag preview flag. Flag-off identity
// is behavioural and already pinned by the coverage
// suite (no family is routed for the three products
// with the flag off); these pins cover the new
// geometry itself, which lives in a .tsx file the
// strip-types runner cannot import, so they are
// source-level by necessity.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const soft = readFileSync(new URL("../components/design-editor/models/SoftProducts.tsx", import.meta.url), "utf8")
const start = soft.indexOf("export function SewnBagShape")
const end = soft.indexOf("export function", start + 10)
const shape = soft.slice(start, end > 0 ? end : undefined)

test("two handle arcs stand on the front and back faces", () => {
  const handles = shape.match(/torusGeometry args=\{\[L\*0\.2, 0\.011/g) ?? []
  assert.equal(handles.length, 2)
  assert.match(shape, /\(W\/2\)\*0\.94/)
  assert.match(shape, /-\(W\/2\)\*0\.94/)
})

test("a drawstring channel ring hugs the hem, with two cord ends at the front", () => {
  assert.match(shape, /drawstring channel/i)
  assert.match(shape, /torusGeometry args=\{\[L\*0\.515, 0\.008/)
  // One JSX element mapped over [-1, 1] renders the two cord ends.
  const cords = shape.match(/cylinderGeometry args=\{\[0\.006, 0\.006, 0\.05/g) ?? []
  assert.equal(cords.length, 1)
  assert.match(shape, /\{\[-1,1\]\.map\(k=><mesh key=\{k\} position=\{\[k\*0\.03/)
})

test("the header states what is modelled and what is not", () => {
  assert.match(shape, /handles and a drawstring channel are/i)
  assert.match(shape, /stitching is not modelled/i)
})
