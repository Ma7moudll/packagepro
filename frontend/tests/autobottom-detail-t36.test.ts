// Batch T36, step 50 — auto-bottom pre-fold pins.
// AutoBottomBox (BoxModels.tsx) gains diagonal crease
// cues on the underside of the lower main bottom
// panel. Flag-off identity is behavioural and already
// pinned by the coverage suite (the autobottom family
// is routed only with its flag on). The geometry lives
// in a .tsx file the strip-types runner cannot import,
// so these pins are source-level by necessity.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const models = readFileSync(new URL("../components/design-editor/models/BoxModels.tsx", import.meta.url), "utf8")
const start = models.indexOf("export function AutoBottomBox")
const end = models.indexOf("export function", start + 10)
const box = models.slice(start, end)

test("two diagonal crease strips sit on the underside of the lower main panel", () => {
  assert.match(box, /\{\[-0\.72,0\.72\]\.map\(r=><mesh key=\{r\} position=\{\[Math\.sign\(r\)\*-l\*0\.18,-b\*1\.5-0\.0007,0\]\} rotation=\{\[0,r,0\]\}/)
  assert.match(box, /boxGeometry args=\{\[l\*0\.52,0\.0012,0\.01\]\}/)
})

test("the header states the cue and its limit", () => {
  assert.match(box, /diagonal\n \/\/ pre-folds are drawn as crease cues/)
  assert.match(box, /glued fold itself is not simulated/)
})
