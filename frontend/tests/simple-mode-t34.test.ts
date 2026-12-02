// Batch T34 Part 2, step 40 — simple-mode logic and
// store wiring.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
  SIMPLE_MODE_LABELS,
  SIMPLE_MODE_HIDDEN_SECTIONS,
  SIMPLE_MODE_HIDDEN_TABS,
  sectionVisibleInSimpleMode,
  tabVisibleInSimpleMode,
} from "../lib/editor/simple-mode.ts"
import { editorSimpleModeEnabled, setEditorSimpleModeForTests } from "../lib/editor/simple-mode-flags.ts"

test("the flag defaults off and the test override works", () => {
  setEditorSimpleModeForTests(undefined)
  assert.equal(editorSimpleModeEnabled(), false)
  setEditorSimpleModeForTests(true)
  assert.equal(editorSimpleModeEnabled(), true)
  setEditorSimpleModeForTests(undefined)
})

test("labels exist in English and Arabic (RTL-safe wording, no direction words)", () => {
  for (const entry of Object.values(SIMPLE_MODE_LABELS)) {
    assert.ok(entry.en.length > 0 && entry.ar.length > 0)
    assert.ok(!/left|right/i.test(entry.en))
  }
})

test("the hidden sets are exactly the gap-list surface named in the module header", () => {
  assert.deepEqual([...SIMPLE_MODE_HIDDEN_SECTIONS], ["tools", "brand", "layers"])
  assert.deepEqual([...SIMPLE_MODE_HIDDEN_TABS], ["price"])
  assert.equal(sectionVisibleInSimpleMode("tools"), false)
  assert.equal(sectionVisibleInSimpleMode("add"), true)
  assert.equal(sectionVisibleInSimpleMode("assets"), true)
  assert.equal(tabVisibleInSimpleMode("price"), false)
  assert.equal(tabVisibleInSimpleMode("design"), true)
})

test("the store carries ui.simpleMode, defaults it off, preserves it, and exposes a setter", () => {
  const types = readFileSync(new URL("../lib/editor/state/types.ts", import.meta.url), "utf8")
  const store = readFileSync(new URL("../lib/editor/state/store.ts", import.meta.url), "utf8")
  assert.match(types, /simpleMode: boolean/)
  assert.match(store, /simpleMode: false,/)
  assert.match(store, /setSimpleMode: \(value: boolean\) => void/)
  assert.match(store, /setSimpleMode: \(value\) =>/)
  assert.match(store, /simpleMode: liveUi\.simpleMode,/)
})
