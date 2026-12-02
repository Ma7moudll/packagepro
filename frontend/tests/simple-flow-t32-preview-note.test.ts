// Batch T32 addendum (c) — the flow states plainly
// that its preview draws library dielines directly
// (routing flag or not) and ignores thickness.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

import { FLOW_LABELS } from "../lib/editor/simple-flow.ts"

test("the preview note exists in both languages and says both things", () => {
  assert.match(FLOW_LABELS.previewNote.en, /routing flag/)
  assert.match(FLOW_LABELS.previewNote.en, /ignores board thickness/)
  assert.ok(FLOW_LABELS.previewNote.ar.length > 0)
})

test("the component renders the preview note", () => {
  const component = readFileSync(new URL("../components/editor/simple/SimpleEditorFlow.tsx", import.meta.url), "utf8")
  assert.match(component, /label\("previewNote"\)/)
})
