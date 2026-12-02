// Batch T41 step 59 — the print row's duplicate label.
// SOURCE-LEVEL pins (the sidebar is a .tsx component
// the strip-types runner cannot import).

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const sidebar = readFileSync(join(here, "..", "components", "editor", "layout", "EditorRightSidebar.tsx"), "utf8")

test("the print block takes a label switch, defaulting to shown for the accordion", () => {
  assert.match(sidebar, /const renderPrintCoverage = \(withLabel = true\) =>/)
  assert.match(sidebar, /\{withLabel && \(/)
})

test("the configuration list renders the print block without its own label", () => {
  assert.match(sidebar, /\{renderPrintCoverage\(false\)\}/)
  // the row title still comes from the labels file, once
  assert.match(sidebar, /SIMPLE_MODE_LABELS\.print\[language === "ar" \? "ar" : "en"\]/)
})

test("the accordion still calls the print block in its default labelled form", () => {
  const accordionCalls = sidebar.match(/\{renderPrintCoverage\(\)\}/g) ?? []
  assert.equal(accordionCalls.length, 1)
})
