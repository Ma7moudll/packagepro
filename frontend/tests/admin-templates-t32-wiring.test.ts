// Batch T32 — wiring pins for the template manager
// component and page. The component cannot be
// imported under node strip-types, so the wiring is
// pinned at source level; the behaviour is pinned
// for real in admin-templates-t32.test.ts.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const component = readFileSync(new URL("../components/editor/admin/TemplateManager.tsx", import.meta.url), "utf8")
const logic = readFileSync(new URL("../lib/editor/admin-templates.ts", import.meta.url), "utf8")
const page = readFileSync(new URL("../app/template-manager/page.tsx", import.meta.url), "utf8")

test("the page renders the manager only when the flag is on", () => {
  assert.match(page, /adminTemplatesEnabled\(\)/)
  assert.match(page, /<TemplateManager \/>/)
})

test("the component gates every control on the ADMIN check and shows the notice", () => {
  assert.match(component, /canManageTemplates\(effectiveRole\)/)
  assert.match(component, /useAuth/)
  assert.match(component, /label\("notice"\)/)
  assert.match(component, /label\("denied"\)/)
})

test("no network calls anywhere in the manager: no fetch, no api routes, no backend imports", () => {
  for (const [name, src] of [["component", component], ["logic", logic]] as const) {
    assert.ok(!/fetch\(/.test(src), `${name} must not fetch`)
    assert.ok(!/["']\/api\//.test(src), `${name} must not reference api routes`)
    assert.ok(!/axios|XMLHttpRequest/.test(src), `${name} must not use an http client`)
  }
})

test("the preview reuses the existing dieline preview path", () => {
  assert.match(component, /dielineConfigFromLibrary/)
  assert.match(component, /generateDielineSVG/)
})

test("direction follows the language and layout uses logical properties only", () => {
  assert.match(component, /dir=\{language === "ar" \? "rtl" : "ltr"\}/)
  assert.ok(!/\b(ml|mr|pl|pr)-\d/.test(component), "no physical margin/padding utilities")
  assert.ok(!/(marginLeft|marginRight|paddingLeft|paddingRight)/.test(component), "no physical style properties")
})

test("the customer flow never imports the manager module", () => {
  const flowComponent = readFileSync(new URL("../components/editor/simple/SimpleEditorFlow.tsx", import.meta.url), "utf8")
  const flowLogic = readFileSync(new URL("../lib/editor/simple-flow.ts", import.meta.url), "utf8")
  assert.ok(!/admin-templates/.test(flowComponent), "the flow component must not import the manager")
  assert.ok(!/admin-templates/.test(flowLogic), "the flow logic must not import the manager")
})
