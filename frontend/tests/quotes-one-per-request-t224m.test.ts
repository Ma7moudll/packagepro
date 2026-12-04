import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

// T224m step 2 — reviewer-confirmed line on the customer quotes
// page (the reviewer's exact string pick, relayed 2026-12-04):
//   EN: "One quote is issued per request."
//   AR: "يُصدَر عرض سعر واحد لكل طلب."
// The AR string carries a diacritic on its first word; the pins
// below compare it byte-for-byte (code point for code point), so
// dropping or altering any character — the diacritic included —
// fails. The page's own i18n mechanism is the inline
// t(en, ar) helper (language === "ar" ? ar : en), the same one
// every other string on this page uses; the line is wired
// through it, so the EN tree renders the EN string and the AR
// tree renders the AR string.

const EN_LINE = "One quote is issued per request."
const AR_LINE = "يُصدَر عرض سعر واحد لكل طلب."

const page = readFileSync(
  new URL("../app/(customer)/quotes/page.tsx", import.meta.url),
  "utf8",
)

// Every t(en, ar) call on the page, as [en, ar] argument pairs.
function tCalls(source: string): Array<[string, string]> {
  const calls: Array<[string, string]> = []
  const re = /t\(\s*"((?:[^"\\]|\\.)*)"\s*,\s*"((?:[^"\\]|\\.)*)"\s*,?\s*\)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(source)) !== null) calls.push([m[1], m[2]])
  return calls
}

test("the page's t() helper selects ar in the AR tree and en otherwise", () => {
  assert.ok(
    page.includes('const t = (en: string, ar: string) => (language === "ar" ? ar : en)'),
    "the page's inline t(en, ar) helper is the selection mechanism",
  )
})

test("the quotes page renders the exact confirmed line via t(EN, AR)", () => {
  const match = tCalls(page).find(([en]) => en === EN_LINE)
  assert.ok(match, "a t() call carries the exact EN line")
  assert.equal(match![1], AR_LINE, "the same call carries the exact AR line as its AR argument")
})

test("the AR line is byte-exact, diacritic included", () => {
  const match = tCalls(page).find(([en]) => en === EN_LINE)
  assert.ok(match, "the line's t() call exists")
  const ar = match![1]
  assert.deepEqual(
    [...ar].map((ch) => ch.codePointAt(0)),
    [...AR_LINE].map((ch) => ch.codePointAt(0)),
    "the AR argument matches the confirmed string code point for code point",
  )
  assert.ok(
    [...AR_LINE].some((ch) => ch.codePointAt(0) === 0x064f),
    "the confirmed AR string carries the U+064F diacritic on its first word",
  )
  assert.ok(
    [...ar].some((ch) => ch.codePointAt(0) === 0x064f),
    "the page's AR argument keeps the U+064F diacritic",
  )
})

test("the line's strings appear exactly once on the page", () => {
  assert.equal(page.split(EN_LINE).length - 1, 1, "the EN line occurs exactly once")
  assert.equal(page.split(AR_LINE).length - 1, 1, "the AR line occurs exactly once")
})

test("the line uses the page's existing muted intro typography", () => {
  const idx = page.indexOf(EN_LINE)
  assert.ok(idx > 0, "the line exists")
  const element = page.slice(Math.max(0, idx - 200), idx)
  assert.ok(
    /className="[^"]*text-sm[^"]*text-slate-600[^"]*"/.test(element),
    "the line's element carries the intro paragraph's text-sm text-slate-600 classes",
  )
})

test("guard: every other user-facing string on the page is unchanged", () => {
  const existing: Array<[string, string]> = [
    ["Quote requests", "طلبات عروض السعر"],
    // T228m disclosed amendment: the intro pair below was
    // updated to the post-T228m intro (the older clause was
    // removed by the reviewer's decision); every other
    // assertion in this file is untouched.
    [
      "Configurations that are priced by quote are reviewed by our team. No price is shown before it is issued.",
      "المواصفات التي تُسعَّر بعرض سعر يراجعها فريقنا. لا يظهر أي سعر قبل إصداره.",
    ],
    [
      "No quote requests yet. When a configuration needs a quote, you can send it from the editor.",
      "لا توجد طلبات عروض سعر بعد. عندما تحتاج مواصفات إلى عرض سعر، يمكنك إرسالها من المحرر.",
    ],
    ["Custom configuration", "مواصفات مخصصة"],
    ["Quantity", "الكمية"],
  ]
  const calls = tCalls(page)
  for (const [en, ar] of existing) {
    assert.ok(
      calls.some(([e, a]) => e === en && a === ar),
      `the pre-existing string pair is unchanged: ${en.slice(0, 40)}…`,
    )
  }
})
