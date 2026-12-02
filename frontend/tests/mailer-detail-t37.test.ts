// Batch T37, step 54 — mailer variant detail pins.
// MailerBox threads a detail key from the product
// type into MailerConstruction, which draws, inside
// the rotating lid group so the cues travel with the
// lid: a self-seal strip and a dashed tear line for
// ecommerce_mailer_box, and a ribbon cross with a bow
// for christmas_gift_box. Other mailer products get
// no detail key and render exactly as before; the two
// variant products reach the mailer family only
// behind the mailer-variants preview flag
// (behavioural routing, pinned by the coverage
// suite). Source-level pins: both components are
// .tsx the strip-types runner cannot import.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const models = readFileSync(new URL("../components/design-editor/models/BoxModels.tsx", import.meta.url), "utf8")
const construction = readFileSync(new URL("../components/design-editor/models/MailerConstruction.tsx", import.meta.url), "utf8")
const mstart = models.indexOf("export function MailerBox")
const mend = models.indexOf("export function", mstart + 10)
const mailer = models.slice(mstart, mend)

test("MailerBox derives the detail key from the exact product type and passes it down", () => {
  assert.match(mailer, /type==="ecommerce_mailer_box"\?"ecommerce":type==="christmas_gift_box"\?"christmas":undefined/)
  assert.match(mailer, /detail=\{detail\}/)
})

test("MailerConstruction accepts the detail key and gates both cue sets on it", () => {
  assert.match(construction, /detail\?: "ecommerce" \| "christmas"/)
  assert.match(construction, /detail==="ecommerce"&&/)
  assert.match(construction, /detail==="christmas"&&/)
})

test("ecommerce: a self-seal strip and a dashed tear line sit on the lid", () => {
  assert.match(construction, /stripMat/)
  assert.match(construction, /boxGeometry args=\{\[lidWidth\*0\.9,0\.002,0\.018\]\}/)
  assert.match(construction, /Array\.from\(\{length:9\}/)
  assert.match(construction, /tearMat/)
})

test("christmas: a ribbon cross and a bow sit on the lid", () => {
  assert.match(construction, /ribbonMat/)
  assert.match(construction, /boxGeometry args=\{\[lidWidth\*0\.98,0\.002,0\.05\]\}/)
  assert.match(construction, /boxGeometry args=\{\[0\.05,0\.002,lidDepth\*0\.96\]\}/)
  assert.match(construction, /torusGeometry args=\{\[0\.02,0\.006,8,16,4\]\}/)
})

test("the header states the cues are appearance only", () => {
  assert.match(construction, /Batch T37 detail cues/i)
  assert.match(construction, /no adhesive\n  \/\/ or tear function is simulated/)
})
