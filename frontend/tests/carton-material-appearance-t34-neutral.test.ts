// Batch T34 addendum (2) — step 38 as first delivered
// was NOT flag-neutral in DesignCanvas3D: it called
// useLanguage() unconditionally (which throws outside
// a LanguageProvider) and gave the canvas wrapper
// position:relative unconditionally. Step 39 fixes
// both: the caption is a child component mounted only
// when the flag is on (so the hook runs only then),
// and the wrapper positioning is applied only when
// the flag is on. These pins hold that shape.
// Addendum: the caption condition later gained the
// carton-family gate and is now named captionOn, so
// these pins assert the new shape AND that captionOn's
// definition starts with `appearanceOn &&` — the
// original flag-off guarantee still fails loudly if
// the flag is ever dropped from the condition.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const canvas = readFileSync(new URL("../components/editor/canvas/DesignCanvas3D.tsx", import.meta.url), "utf8")

test("useLanguage is called exactly once, inside the caption child component", () => {
  assert.equal((canvas.match(/useLanguage\(\)/g) ?? []).length, 1)
  const captionStart = canvas.indexOf("function CartonAppearanceCaption")
  assert.ok(captionStart > -1, "the caption child component exists")
  assert.ok(canvas.indexOf("useLanguage()") > captionStart, "the one call sits inside the caption component")
})

test("the caption is mounted only when the flag is on", () => {
  assert.match(canvas, /\{captionOn && <CartonAppearanceCaption \/>\}/)
  assert.match(canvas, /const captionOn = appearanceOn && /, "the caption condition still requires the flag")
})

test("the wrapper positioning is flag-conditional, so flag-off styling is the pre-T33 style", () => {
  assert.match(canvas, /position: captionOn \? "relative" : undefined/)
  assert.match(canvas, /const captionOn = appearanceOn && /, "the positioning condition still requires the flag")
  assert.ok(!/style=\{\{ background: "#f8f8f8", position: "relative" \}\}/.test(canvas), "no unconditional relative positioning remains")
})
