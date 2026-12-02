// Batch T33 Part 3 — wiring pins for the carton
// material appearance prototype. BoxModels and
// DesignCanvas3D cannot be imported under node
// strip-types, so the wiring is pinned at source
// level; the behaviour is pinned for real in
// carton-material-appearance.test.ts.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const models = readFileSync(new URL("../components/design-editor/models/BoxModels.tsx", import.meta.url), "utf8")
const canvas = readFileSync(new URL("../components/editor/canvas/DesignCanvas3D.tsx", import.meta.url), "utf8")

test("useProductStock consults the appearance only when the flag is on and the family is a carton family", () => {
  assert.match(models, /cartonMaterialAppearanceEnabled\(\)/)
  assert.match(models, /CARTON_APPEARANCE_FAMILIES\.has\(coverage\.family \?\? ""\)/)
  assert.match(models, /appearanceForMaterial\(material\)/)
})

test("the edge material uses the flute pattern texture", () => {
  assert.match(models, /flutePatternFor\(appearance\)/)
  assert.match(models, /createFluteTexture/)
  assert.match(models, /CanvasTexture/)
})

test("the canvas shows the prototype appearance label while the flag is on", () => {
  assert.match(canvas, /cartonMaterialAppearanceEnabled\(\)/)
  assert.match(canvas, /CARTON_APPEARANCE_LABEL/)
})
