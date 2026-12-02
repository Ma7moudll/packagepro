// Batch T41 step 64 — the status line must hold for
// every pricing state. BEHAVIOURAL label checks plus
// SOURCE-LEVEL wiring pins.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"
import { SIMPLE_MODE_LABELS } from "../lib/editor/simple-mode.ts"

test("the status line no longer claims a price is shown (unpriced and error states show none)", () => {
  const en = SIMPLE_MODE_LABELS.statusLine.en
  assert.ok(!/price is shown/i.test(en))
  assert.match(en, /price or the next step/i)
})

test("the stale line exists in both languages and names no engineering term", () => {
  const { en, ar } = SIMPLE_MODE_LABELS.staleLine
  assert.ok(en.trim().length > 0 && ar.trim().length > 0)
  assert.ok(!/dieline|geometry|stored/i.test(en))
})

const here = dirname(fileURLToPath(import.meta.url))
const sidebar = readFileSync(join(here, "..", "components", "editor", "layout", "EditorRightSidebar.tsx"), "utf8")

test("the full dieline status line is untouched outside simple mode", () => {
  assert.match(sidebar, /Stored geometry from an earlier version/)
  assert.match(sidebar, /data-dieline-status=\{dielineStatus\}/)
})
