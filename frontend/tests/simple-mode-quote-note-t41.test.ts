// Batch T41 step 61 — the plain next-step line under a
// "Quote required" footer. The label checks are
// BEHAVIOURAL (they run the real labels module); the
// footer wiring is pinned at SOURCE level.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"
import { SIMPLE_MODE_LABELS } from "../lib/editor/simple-mode.ts"

test("the quote note exists in both languages and promises no timing and no figure", () => {
  const { en, ar } = SIMPLE_MODE_LABELS.quoteNote
  assert.ok(en.trim().length > 0 && ar.trim().length > 0)
  assert.ok(!/[0-9]/.test(en), "the note names a number")
  assert.ok(!/within|hours?|days?|soon|guarantee|free/i.test(en), "the note promises timing or terms")
})

const here = dirname(fileURLToPath(import.meta.url))
const sidebar = readFileSync(join(here, "..", "components", "editor", "layout", "EditorRightSidebar.tsx"), "utf8")

test("the footer shows the note only in simple mode and only in the quote-required state", () => {
  assert.match(sidebar, /\{simpleMode && customQuote && \(/)
  assert.match(sidebar, /SIMPLE_MODE_LABELS\.quoteNote\[language === "ar" \? "ar" : "en"\]/)
})
