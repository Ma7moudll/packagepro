// Batch T21 Part 1 — flag-gated routing of the editor
// dieline fallback to the dieline-gen library.
//
// Flag OFF (the default): generateDieline must be
// byte-identical to the pre-routing function. The
// golden hashes below were computed from the
// unmodified function on the T21 base tree (sha256 of
// the JSON-serialised config, at catalogue dimensions)
// before the dispatcher existed.
// Flag ON: the five deferred products (and any other
// mapped product) come from the library, converted;
// unusable dimensions fall back to legacy.

import { test } from "node:test"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { generateDieline, generateLegacyDieline } from "../lib/editor/utils/dieline-generator.ts"
import { setDielineGenRoutingForTests, dielineGenRoutingEnabled } from "../lib/editor/utils/dieline-gen-bridge.ts"
import { generateDieline as generateLibrary } from "../lib/dieline-gen/index.ts"
import { specForProduct, PRODUCT_RENDER_TYPES } from "../lib/dieline-gen/render-prototype.ts"
import type { ModelDimensions, ProductType } from "../lib/editor/state/types.ts"

const CASES: [ProductType, ModelDimensions][] = [
  ["mailer_box", { length: 265, width: 195, height: 60 }],
  ["ecommerce_mailer_box", { length: 265, width: 195, height: 60 }],
  ["christmas_gift_box", { length: 265, width: 195, height: 60 }],
  ["shipping_box", { length: 300, width: 200, height: 150 }],
  ["rigid_box", { length: 200, width: 150, height: 80 }],
  ["rigid_magnetic_box", { length: 250, width: 200, height: 100 }],
  ["gift_box", { length: 250, width: 200, height: 100 }],
  ["folding_carton", { length: 150, width: 100, height: 200 }],
  ["snap_lock_box", { length: 150, width: 100, height: 200 }],
  ["pizza_box", { length: 300, width: 300, height: 50 }],
  ["pillow_box", { length: 150, width: 100, height: 40 }],
  ["auto_bottom_box", { length: 100, width: 100, height: 350 }],
  ["sleeve", { length: 265, width: 195, height: 60 }],
  ["envelope", { length: 350, width: 5, height: 250 }],
  ["cup", { length: 80, width: 90, height: 100 }],
]

const GOLDEN: Record<string, string> = {
  "mailer_box": "84ffc2a83085be7896dfe006551809376fefeb03510f578ea69bea8094f3f48e",
  "ecommerce_mailer_box": "84ffc2a83085be7896dfe006551809376fefeb03510f578ea69bea8094f3f48e",
  "christmas_gift_box": "84ffc2a83085be7896dfe006551809376fefeb03510f578ea69bea8094f3f48e",
  "shipping_box": "2da322ef92f8ef48ae12fd5870400eb8578da553e2c44ff5b20c693a7491f563",
  "rigid_box": "f193a0afa135190cddfd90321b5005d0a7f01832e3b85a1c44ce8ca7ee2b68e8",
  "rigid_magnetic_box": "bd8df9ec0c669272ca0a622dd2ab4f83f565d5c1d1da76420fbc5590f42387c3",
  "gift_box": "bd8df9ec0c669272ca0a622dd2ab4f83f565d5c1d1da76420fbc5590f42387c3",
  "folding_carton": "ac2babd3869f9730ff25c6e661d7f10ab449fabbff094e6f0227159f4b9e4f44",
  "snap_lock_box": "ac2babd3869f9730ff25c6e661d7f10ab449fabbff094e6f0227159f4b9e4f44",
  "pizza_box": "ef9e8a246120f1c87434731848d70e952f1ac8efd2de49319980f8532a9b8abd",
  "pillow_box": "05678fa807e6f7f37d266a8dae7a1cedd5cc7cf2977cd120f951c4ec4ba22ca0",
  "auto_bottom_box": "e120be0f5a1897aedf1f8fb53a47d1a5f6e8625ea860dd06cc391c56da14ecd5",
  "sleeve": "84ffc2a83085be7896dfe006551809376fefeb03510f578ea69bea8094f3f48e",
  "envelope": "4a6541950712d15e756cb8f3245852a2b8e3d1dc7646664ba08ca9fe4a1a2217",
  "cup": "df303a2be94e05493cc62d8c5ad9d85a940e3d0303548abbd99cee6f867432c2",
}

const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex")

test("routing: the flag defaults off", () => {
  setDielineGenRoutingForTests(null)
  assert.equal(dielineGenRoutingEnabled(), false)
})

test("routing: flag off is byte-identical to the pre-routing function (golden hashes)", () => {
  setDielineGenRoutingForTests(false)
  for (const [p, dims] of CASES) {
    assert.equal(hash(generateDieline(p, dims)), GOLDEN[p], `${p}: flag-off output changed`)
    assert.deepEqual(generateDieline(p, dims), generateLegacyDieline(p, dims), `${p}: flag-off differs from legacy`)
  }
  setDielineGenRoutingForTests(null)
})

test("routing: flag on routes the five deferred products to the library", () => {
  setDielineGenRoutingForTests(true)
  const five: [ProductType, ModelDimensions][] = [
    ["snap_lock_box", { length: 150, width: 100, height: 200 }],
    ["auto_bottom_box", { length: 100, width: 100, height: 350 }],
    ["pillow_box", { length: 150, width: 100, height: 40 }],
    ["sleeve", { length: 265, width: 195, height: 60 }],
    ["envelope", { length: 350, width: 5, height: 250 }],
  ]
  for (const [p, dims] of five) {
    const routed = generateDieline(p, dims)
    assert.notDeepEqual(routed, generateLegacyDieline(p, dims), `${p}: flag-on output is still the legacy output`)
    const { spec, options } = specForProduct(p, dims)
    const lib = generateLibrary(PRODUCT_RENDER_TYPES[p], spec, options)
    assert.equal(routed.faces.length, lib.panels.length, `${p}: face count = library panel count`)
    assert.equal(routed.width, lib.blankWidth * 0.5, `${p}: width = library blank width at the legacy scale`)
    assert.equal(routed.height, lib.blankHeight * 0.5, `${p}: height = library blank height`)
    assert.equal(routed.foldLines.length, lib.folds.length, `${p}: fold lines = library folds`)
  }
  setDielineGenRoutingForTests(null)
})

test("routing: flag on falls back to legacy when the library cannot produce the dimensions", () => {
  setDielineGenRoutingForTests(true)
  const dims = { length: 10, width: 10, height: 10 }
  // Batch T23: the fallback geometry is still exactly
  // the legacy output, but the fallback is no longer
  // silent — a sizeWarning is attached (10 mm is below
  // the generator's 25 mm floor). Before T23 this test
  // asserted a bare deep-equal; the geometry half of
  // that assertion is unchanged.
  const result = generateDieline("snap_lock_box", dims)
  const { sizeWarning, ...geometry } = result
  assert.deepEqual(geometry, generateLegacyDieline("snap_lock_box", dims))
  assert.match(sizeWarning ?? "", /does not fit/)
  setDielineGenRoutingForTests(null)
})
