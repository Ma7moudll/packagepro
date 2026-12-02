// Batch T36, step 52 — stamp pad body-height pins.
// StampPad (BoxModels.tsx): the tray and lid shares
// of the entered height now sum to the whole height
// (0.7 / 0.3), so the recorded body height is what
// the closed pad draws; before, the shares summed
// to 0.87 of it and the rest was not drawn. Flag-off
// identity is behavioural and already pinned by the
// coverage suite (the footprint family is routed
// only with its flag on). Source-level pins: the
// component lives in a .tsx file the strip-types
// runner cannot import.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const models = readFileSync(new URL("../components/design-editor/models/BoxModels.tsx", import.meta.url), "utf8")
const start = models.indexOf("export function StampPad")
const pad = models.slice(start)

test("the tray and lid shares sum to the entered height", () => {
  assert.match(pad, /wallH=h\*0\.7,lidH=h\*0\.3/)
  assert.doesNotMatch(pad, /wallH=h\*0\.55/)
  assert.doesNotMatch(pad, /lidH=h\*0\.32/)
})

test("the header records the change and the previous shares", () => {
  assert.match(pad, /shares now sum to the entered height/i)
  assert.match(pad, /0\.87/)
})
