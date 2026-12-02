// Batch T36, step 51 — sleeve interior pins.
// SleeveBand (BoxModels.tsx) gains an inset liner
// band that draws the interior surface, stepped in
// from the walls. Flag-off identity is behavioural
// and already pinned by the coverage suite (the
// sleeve family is routed only with its flag on).
// The geometry lives in a .tsx file the strip-types
// runner cannot import, so these pins are
// source-level by necessity.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const models = readFileSync(new URL("../components/design-editor/models/BoxModels.tsx", import.meta.url), "utf8")
const start = models.indexOf("export function SleeveBand")
const end = models.indexOf("export function", start + 10)
const band = models.slice(start, end)

test("an inset liner band draws the interior, stepped in from the walls", () => {
  assert.match(band, /width=\{l-b\*3\} height=\{h-0\.004\} outside=\{stock\.inside\} inside=\{stock\.inside\}/)
  assert.match(band, /width=\{w-b\*3\} height=\{h-0\.004\} outside=\{stock\.inside\} inside=\{stock\.inside\}/)
})

test("the header states what the liner is and is not", () => {
  assert.match(band, /inset liner band now draws the interior surface/i)
  assert.match(band, /wrapped box itself is not drawn/i)
})
