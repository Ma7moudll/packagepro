// Batch T34 Part 2, step 41 — simple-mode wiring in the
// two editor sidebars (source-level pins; the sidebar
// components cannot be imported under the node
// strip-types runner).
//
// Flag-off contract: every change is conditional on
// the derived `simpleMode` value, which is
// editorSimpleModeEnabled() && ui.simpleMode — so with
// the flag off, or the mode off, each mount renders
// exactly as before; the toggle itself is rendered
// only when the flag is on.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const left = readFileSync(new URL("../components/editor/layout/EditorLeftSidebar.tsx", import.meta.url), "utf8")
const right = readFileSync(new URL("../components/editor/layout/EditorRightSidebar.tsx", import.meta.url), "utf8")

test("both sidebars derive simpleMode from the flag AND the stored value", () => {
  for (const src of [left, right]) {
    assert.match(src, /editorSimpleModeEnabled\(\) && simpleModeStored/)
    assert.match(src, /useDesignStore\(\(s\) => s\.ui\.simpleMode\)/)
  }
})

test("the toggle exists only behind the flag and flips the stored value", () => {
  assert.match(left, /editorSimpleModeEnabled\(\) && \(/)
  assert.match(left, /setSimpleMode\(!simpleModeStored\)/)
  assert.match(left, /SIMPLE_MODE_LABELS\.toggle/)
  assert.match(left, /aria-pressed=\{simpleMode\}/)
})

test("hidden left sections are filtered from the rail and guarded in content", () => {
  assert.match(left, /MAIN_SECTIONS\.filter\(\(section\) => !simpleMode \|\| sectionVisibleInSimpleMode\(section\.id\)\)/)
  assert.match(left, /if \(simpleMode && !sectionVisibleInSimpleMode\(activeSection\)\) return renderAddSection\(\)/)
})

test("the gap-list panels inside the kept sections are hidden in simple mode", () => {
  assert.match(left, /\{!simpleMode && \([\s\S]{0,600}LogoUploadPanel/)
  assert.match(left, /\{!simpleMode && \([\s\S]{0,600}PatternsPanel/)
  assert.match(left, /\{!simpleMode && \([\s\S]{0,600}TemplateLibrary/)
  assert.match(left, /simpleMode \? \([\s\S]{0,80}renderTextPanel\(\)/)
  assert.match(left, /simpleMode \? \([\s\S]{0,80}renderShapesPanel\(\)/)
})

test("templates stay apply-only: the library mount is unchanged outside simple mode and authoring stays admin-gated", () => {
  assert.match(left, /<TemplateLibrary \/>/)
  assert.match(left, /canAuthorTemplates && \(/)
  assert.match(left, /<TemplateCreator \/>/)
})

test("the right sidebar hides the price tab, the advanced accordion and the board specification panel", () => {
  assert.match(right, /SIDEBAR_TABS\.filter\(\(tab\) => !simpleMode \|\| tabVisibleInSimpleMode\(tab\.id\)\)/)
  assert.match(right, /activeTab === "price" && !simpleMode/)
  assert.match(right, /configuration\.boardStock && !simpleMode &&/)
  assert.match(right, /\{!simpleMode && <BoardSpecificationPanel/)
})
