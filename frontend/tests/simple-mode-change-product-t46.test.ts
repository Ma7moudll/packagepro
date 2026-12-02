// Batch T46 step 66 — PROPOSED, LOCAL, not approved.
// Option A from the T44 proposal: in simple mode with no
// product chosen before the editor opened (no entry
// slug), the product area starts as the loaded product's
// name box with a "Change product" control; the control
// expands the existing chips and dropdown.
//
// Pins by kind:
// - BEHAVIOURAL: the changeProduct label pair, imported
//   from the real labels module.
// - SOURCE-LEVEL: the sidebar wiring (the sidebar is a
//   .tsx component the strip-types runner cannot
//   import) — the collapse state, the branch gate, the
//   expand control, and the collapse-on-product-change
//   effect.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"
import { SIMPLE_MODE_LABELS } from "../lib/editor/simple-mode.ts"

test("the changeProduct label pair exists in English and Arabic (behavioural)", () => {
  assert.ok(SIMPLE_MODE_LABELS.changeProduct, "changeProduct label is missing")
  assert.deepEqual(Object.keys(SIMPLE_MODE_LABELS.changeProduct).sort(), ["ar", "en"])
  assert.equal(SIMPLE_MODE_LABELS.changeProduct.en, "Change product")
  assert.ok(SIMPLE_MODE_LABELS.changeProduct.ar.length > 0, "the Arabic label must be non-empty")
})

const here = dirname(fileURLToPath(import.meta.url))
const sidebar = readFileSync(join(here, "..", "components", "editor", "layout", "EditorRightSidebar.tsx"), "utf8")

test("the expand/collapse state is local component state, starting collapsed (source)", () => {
  assert.match(sidebar, /const \[productPickerExpanded, setProductPickerExpanded\] = useState\(false\)/)
})

test("the collapsed branch is gated on simple mode with the picker not expanded (source)", () => {
  assert.match(sidebar, /simpleMode && !productPickerExpanded \? \(/)
  assert.match(sidebar, /data-current-product="true"/)
  assert.match(sidebar, /data-change-product="true"/)
  assert.match(sidebar, /onClick=\{\(\) => setProductPickerExpanded\(true\)\}/)
  assert.match(sidebar, /SIMPLE_MODE_LABELS\.changeProduct\[/)
})

test("the picker collapses when the loaded product actually changes (source)", () => {
  assert.match(sidebar, /useEffect\(\(\) => \{ setProductPickerExpanded\(false\) \}, \[canonicalType\]\)/)
})

test("the entry-slug branch stays ahead of the new branch (source, guard)", () => {
  const entryAt = sidebar.indexOf("simpleMode && entrySlug ? (")
  const collapsedAt = sidebar.indexOf("simpleMode && !productPickerExpanded ? (")
  assert.ok(entryAt >= 0 && collapsedAt > entryAt, "the step-56 entry branch must come first")
  assert.match(sidebar, /data-entry-product="true"/)
})
