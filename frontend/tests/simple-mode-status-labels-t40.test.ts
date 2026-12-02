// Batch T40 step 57 — plain status wording in simple
// mode. The label parity checks are BEHAVIOURAL (they
// run the real labels module); the component wiring is
// pinned at SOURCE level (.tsx files the strip-types
// runner cannot import).

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"
import { SIMPLE_MODE_LABELS } from "../lib/editor/simple-mode.ts"

test("every simple-mode label has matching English and Arabic keys", () => {
  for (const [key, value] of Object.entries(SIMPLE_MODE_LABELS)) {
    assert.deepEqual(Object.keys(value).sort(), ["ar", "en"], `label ${key} must carry exactly en and ar`)
    assert.ok(value.en.trim().length > 0, `label ${key} en is empty`)
    assert.ok(value.ar.trim().length > 0, `label ${key} ar is empty`)
  }
})

test("the plain status line names no readiness state and no price figure", () => {
  const en = SIMPLE_MODE_LABELS.statusLine.en
  assert.ok(!/available|readiness|dieline|production/i.test(en), "status line keeps engineering wording")
  assert.ok(!/[0-9]/.test(en), "status line names a number")
})

const here = dirname(fileURLToPath(import.meta.url))
const sidebar = readFileSync(join(here, "..", "components", "editor", "layout", "EditorRightSidebar.tsx"), "utf8")
const header = readFileSync(join(here, "..", "components", "editor", "layout", "EditorHeader.tsx"), "utf8")

test("the sidebar swaps the readiness line for the plain line only in simple mode", () => {
  assert.match(sidebar, /simpleMode\?<p className="text-\[10px\] text-slate-600">\{SIMPLE_MODE_LABELS\.statusLine/)
  assert.match(sidebar, /readinessLabel\(currentCatalogue\.readiness\.preview/)
  assert.match(sidebar, /dielineStatus==='unsupported'\?<p role="status"/)
  // Extended by Batch T41 step 64: the stale-geometry
  // state ("stored") also surfaces in simple mode, in
  // plain words.
  assert.match(sidebar, /dielineStatus==='stored'\?<p role="status"/)
  assert.match(sidebar, /SIMPLE_MODE_LABELS\.staleLine/)
})

test("the header hides the layers count only in simple mode", () => {
  assert.match(header, /\{!simpleMode && \(/)
  assert.match(header, /Layers"}: \{layersCount\}/)
})
