// Batch T40 step 58 — the single configuration list in
// simple mode. SOURCE-LEVEL pins (the sidebar is a .tsx
// component the strip-types runner cannot import); the
// row labels ride on the step 57 parity test, which
// iterates every entry of SIMPLE_MODE_LABELS.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const sidebar = readFileSync(join(here, "..", "components", "editor", "layout", "EditorRightSidebar.tsx"), "utf8")

test("the list exists, is simple-mode only, and reuses the shared control renderers", () => {
  assert.match(sidebar, /data-simple-config-list="true"/)
  assert.match(sidebar, /\{simpleMode \? \(/)
  assert.match(sidebar, /\{renderSimpleConfigList\(\)\}/)
  // one definition each: the controls are defined once and called from both arrangements
  for (const name of ["renderDimensionFields", "renderMaterialCandidate", "renderPrintCoverage", "renderQuantitySelect"]) {
    const defs = sidebar.match(new RegExp(`const ${name} =`, "g")) ?? []
    assert.equal(defs.length, 1, `${name} must be defined exactly once`)
    const calls = sidebar.match(new RegExp(`\\{${name}\\(\\)\\}|\\{renderSimpleConfigList`, "g")) ?? []
    assert.ok(calls.length >= 1)
  }
})

test("the quantity select leaves the footer only in simple mode", () => {
  assert.match(sidebar, /\{!simpleMode && renderQuantitySelect\(\)\}/)
})

test("the full-mode accordion still renders, with the board specification panel still full-mode only", () => {
  assert.match(sidebar, /<Accordion type="single" collapsible defaultValue="dimensions"/)
  assert.match(sidebar, /\{!simpleMode && <BoardSpecificationPanel/)
  assert.match(sidebar, /\{renderProductBlock\(\)\}/)
})
