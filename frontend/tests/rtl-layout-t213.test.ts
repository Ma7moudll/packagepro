/**
 * T213m — Arabic/RTL layout pass pins.
 *
 * These legs pin the LAYOUT-ONLY fixes of the RTL pass:
 * logical properties where a physical property broke the
 * mirror, flex `gap` where `space-x` put the spacing on the
 * wrong side under RTL, `rtl:-scale-x-100` on directional
 * arrows, and an explicit direction on the editor sidebar's
 * Radix Tabs (whose direction context defaults to ltr and
 * otherwise stamps dir="ltr" over the panel's Arabic).
 *
 * Every leg fails on the base for the stated reason; the DOM
 * measurements behind them are in the T213m report (footer
 * row gaps 0px in RTL, catalogue search icon on the physical
 * left with its clearance on the wrong side, the editor text
 * panel's add rows computing direction ltr in Arabic).
 * The final leg is a guard: it passes on the base too and
 * pins that this pass did not touch money/digit rendering.
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const read = (rel: string) => readFileSync(join(here, "..", rel), "utf8")

const arrowLines = (src: string) =>
  src.split("\n").filter((l) => /<Arrow(Right|Left)\b/.test(l))

test("R1: catalogue search icon and clearance sit at the inline start", () => {
  const src = read("app/(shop)/products/page.tsx")
  const icon = src.split("\n").find((l) => l.includes("<Search") && l.includes("absolute"))
  assert.ok(icon, "search icon line exists")
  assert.ok(icon!.includes("start-3"), "icon uses logical start-3")
  assert.ok(!icon!.includes("left-3"), "icon no longer pinned to the physical left")
  const input = src.split("\n").find((l) => l.includes('className="pl-9"') || l.includes("ps-9"))
  assert.ok(input, "search input line exists")
  assert.ok(input!.includes("ps-9"), "input clearance is padding-inline-start")
  assert.ok(!src.includes('className="pl-9"'), "no physical pl-9 remains on the search input")
})

test("R2: footer rows space with direction-agnostic gap, never space-x", () => {
  const src = read("components/layout/footer.tsx")
  assert.ok(!src.includes("space-x-"), "no space-x utilities remain in the footer")
  assert.ok(src.includes("flex items-center gap-2"), "logo row uses gap-2")
  assert.ok(src.includes("flex gap-4"), "social row uses gap-4")
  assert.equal((src.match(/flex items-center gap-3/g) || []).length, 3, "three contact rows use gap-3")
  assert.ok(src.includes("flex gap-2"), "newsletter row uses gap-2")
})

test("R3a: home directional arrows flip in RTL with logical margins", () => {
  const lines = arrowLines(read("app/page.tsx"))
  assert.equal(lines.length, 3)
  for (const l of lines) {
    assert.ok(l.includes("rtl:-scale-x-100"), `arrow flips: ${l.trim()}`)
    assert.ok(l.includes("me-2"), `arrow margin is logical: ${l.trim()}`)
    assert.ok(!l.includes("mr-2"), `no physical mr-2: ${l.trim()}`)
  }
})

test("R3b: cart checkout arrows flip in RTL with logical margins", () => {
  const lines = arrowLines(read("app/(shop)/cart/page.tsx"))
  assert.equal(lines.length, 2)
  for (const l of lines) {
    assert.ok(l.includes("rtl:-scale-x-100"), `arrow flips: ${l.trim()}`)
    assert.ok(l.includes("me-2"), `arrow margin is logical: ${l.trim()}`)
  }
})

test("R3c: checkout continue/back arrows flip in RTL with logical margins", () => {
  const lines = arrowLines(read("app/(shop)/checkout/page.tsx"))
  assert.equal(lines.length, 2)
  for (const l of lines) assert.ok(l.includes("rtl:-scale-x-100"), `arrow flips: ${l.trim()}`)
  assert.ok(lines[0].includes("ms-2"), "continue arrow margin is margin-inline-start")
  assert.ok(lines[1].includes("me-2"), "back arrow margin is margin-inline-end")
})

test("R3d: catalogue and product-page arrows flip in RTL", () => {
  const cat = arrowLines(read("app/(shop)/products/page.tsx"))
  assert.equal(cat.length, 1)
  assert.ok(cat[0].includes("rtl:-scale-x-100") && cat[0].includes("ms-2"))
  const detail = arrowLines(read("app/(shop)/products/[id]/page.tsx"))
  assert.equal(detail.length, 4)
  for (const l of detail) assert.ok(l.includes("rtl:-scale-x-100"), `arrow flips: ${l.trim()}`)
  assert.ok(detail[0].includes("me-2"), "not-found back arrow margin is logical")
  assert.ok(detail[1].includes("me-1.5"), "back link arrow margin is logical")
  assert.ok(detail[2].includes("ms-2"), "quote arrow margin is logical")
})

test("R4a: editor sidebar Tabs carry the panel direction explicitly", () => {
  const src = read("components/editor/layout/EditorLeftSidebar.tsx")
  const tabs = src.split("\n").filter((l) => l.includes("<Tabs "))
  assert.ok(tabs.length >= 2, "sidebar has multiple Tabs roots")
  for (const l of tabs) {
    assert.ok(l.includes('dir={isRTL ? "rtl" : "ltr"}'), `Tabs root carries direction: ${l.trim()}`)
  }
})

test("R4b: editor text add-rows use logical margin and start alignment", () => {
  const src = read("components/editor/layout/EditorLeftSidebar.tsx")
  assert.equal((src.match(/justify-center me-3/g) || []).length, 3, "three add-row icon boxes use me-3")
  assert.ok(!src.includes("justify-center mr-3"), "no physical mr-3 remains on the add rows")
  assert.ok(src.includes('<div className="text-start">'), "heading add-row text aligns to start")
  assert.ok(!src.includes('<div className="text-left">'), "no physical text-left remains on the heading row")
})

test("R4c: editor header leading icons use logical margins", () => {
  const src = read("components/editor/layout/EditorHeader.tsx")
  assert.ok(!src.includes("mr-2"), "no physical mr-2 remains in the editor header")
  assert.equal((src.match(/me-2/g) || []).length, 5, "five leading icons use me-2")
})

test("R4d: editor shell notice uses start alignment and logical margins", () => {
  const src = read("components/editor/layout/EditorShell.tsx")
  assert.ok(src.includes("break-words text-start"), "notice description aligns to start")
  assert.ok(!src.includes("break-words text-left"), "no physical text-left on the description")
  assert.equal((src.match(/underline me-3/g) || []).length, 2, "two notice actions use me-3")
  assert.equal((src.match(/underline ms-3/g) || []).length, 1, "one notice action uses ms-3")
})

test("GUARD: money and digit rendering are untouched by this pass", () => {
  const money = read("lib/money.ts")
  assert.ok(money.includes("\\u2066") && money.includes("\\u2069"), "money isolate wrap intact")
  const utils = read("lib/utils.ts")
  assert.ok(utils.includes("ar-EG-u-nu-latn"), "dates still pin Latin digits")
})
