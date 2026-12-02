// Batch T42 step 65 — the plain line under the footer's
// "Price unavailable" state. The label checks are
// BEHAVIOURAL (real labels module; the generic EN/AR
// key-match test in the step-57 file iterates every
// label, this one included); the footer wiring is
// pinned at SOURCE level.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"
import { SIMPLE_MODE_LABELS } from "../lib/editor/simple-mode.ts"

test("the price note exists in both languages and promises no timing and no figure", () => {
  const { en, ar } = SIMPLE_MODE_LABELS.priceNote
  assert.ok(en.trim().length > 0 && ar.trim().length > 0)
  assert.ok(!/[0-9]/.test(en), "the note names a number")
  assert.ok(!/within|hours?|days?|soon|guarantee|free/i.test(en), "the note promises timing or terms")
})

test("the note names only the two paths the error state really offers", () => {
  assert.match(SIMPLE_MODE_LABELS.priceNote.en, /Retry price/)
  assert.match(SIMPLE_MODE_LABELS.priceNote.en, /Continue/)
})

const here = dirname(fileURLToPath(import.meta.url))
const sidebar = readFileSync(join(here, "..", "components", "editor", "layout", "EditorRightSidebar.tsx"), "utf8")

test("the footer shows the note only in simple mode and only in the error state; Retry is untouched", () => {
  assert.match(sidebar, /\{simpleMode && pricing\.status === "error" && \(/)
  assert.match(sidebar, /SIMPLE_MODE_LABELS\.priceNote\[language === "ar" \? "ar" : "en"\]/)
  assert.match(sidebar, /\{pricing\.status === "error" && <Button variant="outline" size="sm" onClick=\{pricing\.retry\}/)
  // Continue is disabled only for quote-required products,
  // which is what makes the note's second path true.
  assert.match(sidebar, /<Button onClick=\{onContinue\} disabled=\{customQuote\}/)
})
