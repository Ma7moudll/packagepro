/**
 * Batch T109 tests: Arabic bidi fixes (T103 finding F6).
 *
 * Measured on the base with a browser rig (per-character positions):
 * - the order detail dimension run 100×200×300mm displayed reversed
 *   with the unit migrated (visual order 300 mm 200 100);
 * - the footer phone's groups reorder in RTL (direction rtl, no
 *   isolation);
 * - the footer's bottom links touch: Privacy↔Terms gap measured
 *   0px (space-x uses physical margins; one pair loses its gap in
 *   RTL) while Terms↔Shipping measured 24px;
 * - an English product description inside an Arabic page renders
 *   its final period at the visual start (RTL paragraph embedding
 *   an LTR run).
 * The fixes are render-site direction treatments: dir="ltr" on
 * LTR-notation runs (dimensions, phone), flex gap instead of
 * physical space-x margins, and dir="auto" on data-description
 * paragraphs so the direction follows the content. These are
 * source pins over the exact treatments (.tsx components cannot
 * be imported by the Node test runner); the behavioural proof is
 * the rig measurements in the report.
 */
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8")
const orderDetail = read("../app/(customer)/orders/[id]/page.tsx")
const approve = read("../app/(customer)/orders/[id]/approve/page.tsx")
const productDetail = read("../app/(shop)/products/[id]/page.tsx")
const productList = read("../app/(shop)/products/page.tsx")
const templates = read("../app/(shop)/templates/page.tsx")
const footer = read("../components/layout/footer.tsx")
const reviews = read("../app/(customer)/reviews/page.tsx")

test("T109: dimension runs are LTR-directed at every customer composition site", () => {
  assert.match(orderDetail, /<span dir="ltr">\s*\{item\.dimensions\.length\}×\{item\.dimensions\.width\}/)
  assert.match(approve, /<span className="font-medium" dir="ltr">/)
  assert.match(productDetail, /<span className="ml-2 text-xs text-muted-foreground" dir="ltr">/)
  assert.match(templates, /<Badge[^>]*dir="ltr"[^>]*>/)
})

test("T109: the footer phone keeps its LTR notation inside Arabic text", () => {
  // T101 updated this pin's expression: the span now renders
  // the resolver's effective phone (contact.phone) instead of
  // the placeholder constant directly. The pinned property —
  // the phone sits in a dir="ltr" span — is unchanged, and
  // T101's identity test proves the placeholder case renders
  // the same number byte for byte.
  assert.match(footer, /<span className="text-slate-300" dir="ltr">\{contact\.phone\}<\/span>/)
})

test("T109: the footer bottom links use direction-aware gap, not physical space-x margins", () => {
  assert.match(footer, /<div className="flex gap-6 mt-4 md:mt-0">/)
  assert.doesNotMatch(footer, /flex space-x-6 mt-4 md:mt-0/)
})

test("T109: catalogue description paragraphs follow their content's direction (dir=auto)", () => {
  assert.match(productList, /<p className="mt-1 line-clamp-2 text-sm text-muted-foreground" dir="auto">/)
  assert.match(productDetail, /<p className="mt-2 text-muted-foreground" dir="auto">\{product\.shortDescription\}<\/p>/)
  assert.match(productDetail, /<p className="mt-3 text-sm leading-relaxed text-muted-foreground" dir="auto">/)
})

test("T110c: the reviews meta line isolates the date from the reviewer name", () => {
  // Measured on the base (rig110c): in RTL the un-isolated
  // date run splits around the English reviewer name —
  // "2024/1/Ahmad Mohammed • 20". The date now renders in a
  // dir="ltr" span with the locale's U+200F marks stripped:
  // the rig showed the span alone was NOT enough (the marks
  // are strong-RTL characters and reordered the number
  // groups inside the span to "202024/1/"); without them the
  // date's characters measure strictly left-to-right.
  assert.match(
    reviews,
    /\{review\.author\} • <span dir="ltr">\{formatDate\(review\.date, language\)\.replace\(\/\\u200f\/g, ""\)\}<\/span>/,
  )
})
