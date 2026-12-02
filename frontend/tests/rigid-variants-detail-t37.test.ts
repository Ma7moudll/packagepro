// Batch T37, step 53 — rigid variant detail pins.
// RigidBox (BoxModels.tsx) gains a product-specific
// prototype detail for each of the five non-magnetic
// rigid variants, gated on the exact product type:
// a ring slot and ring for jewellery, a mirror under
// the lid for cosmetic, neck cradles for wine, a lid
// window and tissue for flower, a tissue sheet for
// shirt. The five reach RigidBox only behind the
// rigid-variants preview flag (behavioural routing,
// pinned by the coverage suite); flag-off there is no
// preview at all. The geometry lives in a .tsx file
// the strip-types runner cannot import, so these pins
// are source-level by necessity. The magnetic block
// from step 43 must stay exactly as it was.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const models = readFileSync(new URL("../components/design-editor/models/BoxModels.tsx", import.meta.url), "utf8")
const start = models.indexOf("export function RigidBox")
const end = models.indexOf("export function", start + 10)
const box = models.slice(start, end)

test("each variant detail is gated on its exact product type", () => {
  for (const t of ["rigid_jewellery_box", "rigid_cosmetic_box", "rigid_wine_box", "rigid_flower_box", "rigid_shirt_box"]) {
    assert.match(box, new RegExp(`props\\.type==="${t}"`))
  }
})

test("jewellery: an insert tray with a ring slot and a standing ring", () => {
  assert.match(box, /isJewellery&&/)
  assert.match(box, /torusGeometry args=\{\[0\.016,0\.0035,8,20\]\}/)
  assert.match(box, /ringMat/)
})

test("cosmetic: a mirror panel under the lid top", () => {
  assert.match(box, /isCosmetic&&/)
  assert.match(box, /mirrorMat/)
  assert.match(box, /position=\{\[0,lh-b-0\.002,0\]\}/)
})

test("wine: two neck cradle arcs stand in the base", () => {
  assert.match(box, /isWine&&/)
  assert.match(box, /\[-0\.25,0\.25\]\.map\(f=><mesh key=\{f\} position=\{\[f\*l,b\+0\.01,0\]\} rotation=\{\[0,Math\.PI\/2,0\]\} material=\{stock\.edge\}>/)
})

test("flower: a translucent window on the lid and tissue in the base", () => {
  assert.match(box, /isFlower&&/)
  assert.match(box, /windowMat/)
  assert.match(box, /tissueMat/)
})

test("shirt: a tissue sheet lies in the base", () => {
  assert.match(box, /isShirt&&/)
  assert.match(box, /l\*0\.92,0\.005,w\*0\.92/)
})

test("the magnetic detail from step 43 is unchanged", () => {
  assert.match(box, /const isMagnetic=MAGNETIC_RIGID_TYPES\.includes\(props\.type\)/)
  assert.equal((box.match(/isMagnetic&&/g) ?? []).length, 2)
})
