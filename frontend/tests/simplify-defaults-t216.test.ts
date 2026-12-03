/**
 * T216m — Phase 2 simplification shortlist pins (S1–S4 from the
 * T215m study). Defaults and section order only: no string content,
 * no behaviour, price, readiness or claim change.
 *
 * S1: the left Add accordion defaults to Text expanded only
 *     (Upload collapsed), so the text add buttons are in view at
 *     load — the study measured the Heading button at y ≈ 1055
 *     (below the panel fold) with Upload expanded.
 * S2: the right Design accordion defaults its open section to
 *     Dimensions, so the size milestone is 1 click, not 2.
 * S3: the Design accordion section order is Dimensions, Material,
 *     Background, Product Type, Advanced Options.
 * S4: the Add accordion section order puts Text and Shapes before
 *     Upload and Logo.
 *
 * The final leg is a guard: it passes on the base too and pins that
 * this pass changed nothing but the four defaults/orders — the two
 * accordions keep their types (multiple / single collapsible), and
 * no accordion state is persisted (no storage keys introduced), so
 * the defaults apply at every fresh mount exactly as before.
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const read = (rel: string) => readFileSync(join(here, "..", rel), "utf8")

const left = read("components/editor/layout/EditorLeftSidebar.tsx")
const right = read("components/editor/layout/EditorRightSidebar.tsx")

/** Extract the Add accordion block from the left sidebar source. */
const addAccordion = (() => {
  const start = left.indexOf('defaultValue={["text"]}') >= 0
    ? left.lastIndexOf("<Accordion", left.indexOf('defaultValue={["text"]}'))
    : left.indexOf('<Accordion type="multiple"')
  const end = left.indexOf("</Accordion>", start)
  return left.slice(start, end)
})()

/** Extract the Design accordion block from the right sidebar source. */
const designAccordion = (() => {
  const anchor = right.indexOf('<Accordion type="single"')
  const end = right.indexOf("</Accordion>", anchor)
  return right.slice(anchor, end)
})()

const itemOrder = (block: string) =>
  [...block.matchAll(/<AccordionItem value="([a-z-]+)"/g)].map((m) => m[1])

test("S1: Add accordion defaults to Text expanded only (Upload collapsed)", () => {
  const line = left.split("\n").find((l) => l.includes("<Accordion") && l.includes("defaultValue"))
  assert.ok(line, "the Add accordion line exists")
  assert.ok(line!.includes('defaultValue={["text"]}'), "default expanded set is exactly [text]")
  assert.ok(!line!.includes('"upload"'), "upload is not in the default expanded set")
})

test("S4: Add accordion order is Text, Shapes, Upload, Logo", () => {
  assert.deepEqual(itemOrder(addAccordion), ["text", "shapes", "upload", "logo"])
})

test("S2: Design accordion defaults its open section to Dimensions", () => {
  const line = right.split("\n").find((l) => l.includes("<Accordion") && l.includes("defaultValue"))
  assert.ok(line, "the Design accordion line exists")
  assert.ok(line!.includes('defaultValue="dimensions"'), "default open section is dimensions")
  assert.ok(!line!.includes('defaultValue="product"'), "product is no longer the default open section")
})

test("S3: Design accordion order is Dimensions, Material, Background, Product Type, Advanced Options", () => {
  assert.deepEqual(itemOrder(designAccordion), [
    "dimensions",
    "material",
    "background",
    "product",
    "advanced",
  ])
})

test("guard: accordion mechanics and persistence semantics unchanged", () => {
  assert.ok(left.includes('<Accordion type="multiple"'), "Add accordion stays type=multiple")
  assert.ok(right.includes('<Accordion type="single" collapsible'), "Design accordion stays single + collapsible")
  for (const src of [left, right]) {
    assert.ok(!src.includes("localStorage"), "no localStorage introduced for accordion state")
    assert.ok(!src.includes("sessionStorage"), "no sessionStorage introduced for accordion state")
  }
})
