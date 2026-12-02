// Batch T41 step 60 — secondary top-bar controls hidden
// in simple mode. SOURCE-LEVEL pins (EditorHeader is a
// .tsx component the strip-types runner cannot import).

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const header = readFileSync(join(here, "..", "components", "editor", "layout", "EditorHeader.tsx"), "utf8")

test("the Mockup/Share block, the below-xl menu and the Tutorial button are gated on not-simple", () => {
  const gates = header.match(/\{!simpleMode && \(/g) ?? []
  assert.ok(gates.length >= 4, `expected at least 4 simple-mode gates (incl. the step 57 layers gate), got ${gates.length}`)
  assert.match(header, /onClick=\{\(\) => setMockupOpen\(true\)\}/)
  assert.match(header, /onClick=\{\(\) => setShareOpen\(true\)\}/)
  assert.match(header, /onClick=\{\(\) => setShowTutorial\(true\)\}/)
})

test("the dialogs stay mounted and the handlers are unchanged", () => {
  assert.match(header, /<MockupGallery open=\{mockupOpen\} onOpenChange=\{setMockupOpen\} hideTrigger \/>/)
  assert.match(header, /<ShareDialog open=\{shareOpen\} onOpenChange=\{setShareOpen\} hideTrigger \/>/)
  assert.match(header, /<TutorialOverlay/)
})

test("the essentials are not gated: undo, redo, Add to Cart, Save, Close render unconditionally", () => {
  assert.match(header, /onClick=\{undo\}/)
  assert.match(header, /onClick=\{redo\}/)
  assert.match(header, /<AddToCart/)
  assert.match(header, /onClick=\{handleSave\}/)
  assert.match(header, /aria-label=\{language === "ar" \? "إغلاق المحرر" : "Close Editor"\}/)
})
