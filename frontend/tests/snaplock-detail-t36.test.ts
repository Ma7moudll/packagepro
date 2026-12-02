// Batch T36, step 48 — snap-lock interlock pins.
// SnapLockBox (BoxModels.tsx) gains the tab-and-slit
// cue on its bottom: tabs on the front main flap
// tucking under the back main flap, slits drawn on
// the back flap at the same stations. Flag-off
// identity is behavioural and already pinned by the
// coverage suite (the snaplock family is routed only
// with its flag on; bottle_box joins it only with its
// own flag). The geometry lives in a .tsx file the
// strip-types runner cannot import, so these pins are
// source-level by necessity.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const models = readFileSync(new URL("../components/design-editor/models/BoxModels.tsx", import.meta.url), "utf8")
const start = models.indexOf("export function SnapLockBox")
const end = models.indexOf("export function", start + 10)
const box = models.slice(start, end)

test("tabs protrude from the front main flap's meeting edge, under the back flap", () => {
  assert.match(box, /\[-0\.28,0,0\.28\]\.map\(f=><mesh key=\{f\} position=\{\[f\*l,-b\*0\.55,-w\*0\.045\]\}/)
  assert.match(box, /boxGeometry args=\{\[l\*0\.12,b\*0\.9,w\*0\.09\]\}/)
})

test("slits are drawn on the back main flap at the same stations", () => {
  assert.match(box, /slitMat/)
  assert.match(box, /position=\{\[f\*l,b\*0\.51,-w\*0\.06\]\}/)
  assert.match(box, /boxGeometry args=\{\[l\*0\.13,0\.0012,0\.008\]\}/)
})

test("the header states the cue and its limit", () => {
  assert.match(box, /tab-and-slit\n \/\/ interlock is drawn as a prototype cue/)
  assert.match(box, /fold sequence is not\n \/\/ simulated/)
})
