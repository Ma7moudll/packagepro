// Batch T31 — wiring pins for the simple flow
// component and page. The component cannot be
// imported under node strip-types, so the wiring is
// pinned at source level; the behaviour is pinned
// for real in simple-flow-t31.test.ts.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const component = readFileSync(new URL("../components/editor/simple/SimpleEditorFlow.tsx", import.meta.url), "utf8")
const page = readFileSync(new URL("../app/simple-editor/page.tsx", import.meta.url), "utf8")

test("the page renders the flow only when the flag is on", () => {
  assert.match(page, /simpleFlowEnabled\(\)/)
  assert.match(page, /<SimpleEditorFlow \/>/)
})

test("direction follows the language and layout uses logical properties only", () => {
  assert.match(component, /dir=\{language === "ar" \? "rtl" : "ltr"\}/)
  assert.match(component, /marginInline/)
  assert.ok(!/\b(ml|mr|pl|pr)-\d/.test(component), "no physical margin/padding utilities")
  assert.ok(!/text-(left|right)/.test(component), "no physical text alignment")
  assert.ok(!/(marginLeft|marginRight|paddingLeft|paddingRight)/.test(component), "no physical style properties")
})

test("the component offers template application and no template editing control", () => {
  assert.match(component, /applyTemplate/)
  assert.match(component, /FLOW_TEMPLATES/)
  assert.ok(!/(new|create|edit|delete|remove)\s+template/i.test(component), "no template-writing control text")
})

test("all visible strings come from the bilingual label set", () => {
  assert.match(component, /FLOW_LABELS/)
  assert.match(component, /FLOW_STEPS/)
  // T71 S2: the summary price now comes from the live quote hook
  // and the shared money helper, not summaryPriceLabel(undefined).
  assert.match(component, /useFlowQuote/)
  assert.match(component, /moneyText/)
})
