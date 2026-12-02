// Batch T39 step 55 — the simple-mode toggle label fit.
//
// The toggle sits in the w-14 (56px) icon rail. At the
// step 41 text size (text-[9px]) the longest label word
// rendered at the rail's full width and was clipped at
// the rail edge in the T38 browser proof. The fix lives
// entirely inside the toggle button, which renders only
// when NEXT_PUBLIC_EDITOR_SIMPLE_MODE is on, so the
// flag-off editor is unchanged by construction (the
// flag-off absence pin lives in the step 41 tests).
// These pins are SOURCE-LEVEL: the sidebar is a .tsx
// component the strip-types test runner cannot import.
//
// The fit itself (no clipped glyphs) is proven by the
// T39 browser re-shoot, not by these tests.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const sidebar = readFileSync(join(here, "..", "components", "editor", "layout", "EditorLeftSidebar.tsx"), "utf8")
const toggleStart = sidebar.indexOf('data-simple-mode-toggle="true"')
const toggleBlock = sidebar.slice(toggleStart - 200, toggleStart + 1400)

test("the toggle button spans the rail width with a small inset", () => {
  assert.ok(toggleStart > 0, "the toggle carries its marker attribute")
  assert.match(toggleBlock, /w-full min-w-0 px-0\.5/)
})

test("both toggle label spans are full-width, centred and sized to fit the rail", () => {
  const spans = toggleBlock.match(/text-\[8px\] leading-\[1\.15\]/g) ?? []
  assert.equal(spans.length, 2)
  assert.match(toggleBlock, /block w-full text-center text-\[8px\] leading-\[1\.15\] font-medium/)
  assert.match(toggleBlock, /block w-full text-center text-\[8px\] leading-\[1\.15\]/)
})

test("the toggle still renders only behind the simple-mode flag", () => {
  assert.match(sidebar, /editorSimpleModeEnabled\(\) && \(\s*<button\s+type="button"\s+data-simple-mode-toggle="true"/)
})
