import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

// T228m — remove the OLDER "one quote per request" clause from
// the customer quotes page intro. The reviewer decided the
// older clause goes now that his own confirmed line (T224m)
// sits directly above the intro:
//   EN line (kept, untouched): "One quote is issued per request."
//   AR line (kept, untouched): "يُصدَر عرض سعر واحد لكل طلب."
// The intro after removal must read EXACTLY:
//   EN: "Configurations that are priced by quote are reviewed
//        by our team. No price is shown before it is issued."
//   AR: "المواصفات التي تُسعَّر بعرض سعر يراجعها فريقنا. لا يظهر
//        أي سعر قبل إصداره."
// The only edit beyond the clause removal is the EN sentence-
// initial capitalisation of the existing word "no" -> "No"
// (the reviewer ruled this is the same word with sentence-
// initial case, not new copy). The AR sentence is untouched
// apart from the clause removal itself.
// The pins extract the page's t(en, ar) pairs from source —
// the same mechanism as the T224m pins; rendered-DOM equality
// is evidenced separately by the browser rig.

const EN_LINE = "One quote is issued per request."
const AR_LINE = "يُصدَر عرض سعر واحد لكل طلب."
const EN_CLAUSE = "You receive one quote per request"
const AR_CLAUSE = "يصلك عرض سعر واحد لكل طلب"
const OLD_EN_INTRO =
  "Configurations that are priced by quote are reviewed by our team. You receive one quote per request — no price is shown before it is issued."
const OLD_AR_INTRO =
  "المواصفات التي تُسعَّر بعرض سعر يراجعها فريقنا. يصلك عرض سعر واحد لكل طلب — لا يظهر أي سعر قبل إصداره."
const NEW_EN_INTRO =
  "Configurations that are priced by quote are reviewed by our team. No price is shown before it is issued."
const NEW_AR_INTRO =
  "المواصفات التي تُسعَّر بعرض سعر يراجعها فريقنا. لا يظهر أي سعر قبل إصداره."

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

test("the EN intro equals the clause-free sentence byte-exactly", () => {
  const match = tCalls(page).find(([en]) => en.startsWith("Configurations that are priced by quote"))
  assert.ok(match, "the intro t() call exists")
  assert.equal(match![0], NEW_EN_INTRO, "the EN intro is exactly the assessed post-removal sentence")
})

test("the EN intro no longer carries the older clause", () => {
  assert.ok(!page.includes(EN_CLAUSE), "the older EN clause appears nowhere on the page")
  assert.ok(!page.includes(OLD_EN_INTRO), "the old EN intro appears nowhere on the page")
})

test("the AR intro equals the clause-free sentence byte-exactly", () => {
  const match = tCalls(page).find(([en]) => en.startsWith("Configurations that are priced by quote"))
  assert.ok(match, "the intro t() call exists")
  assert.equal(match![1], NEW_AR_INTRO, "the AR intro is exactly the assessed post-removal sentence")
})

test("the AR intro no longer carries the older clause", () => {
  assert.ok(!page.includes(AR_CLAUSE), "the older AR clause appears nowhere on the page")
  assert.ok(!page.includes(OLD_AR_INTRO), "the old AR intro appears nowhere on the page")
})

test("the intro pair is wired through the page's own t() helper as one call", () => {
  const match = tCalls(page).find(([en]) => en === NEW_EN_INTRO)
  assert.ok(match, "one t() call carries the new EN intro")
  assert.equal(match![1], NEW_AR_INTRO, "the same call carries the new AR intro")
})

test("guard: the reviewer's confirmed line is present byte-exactly, once per locale", () => {
  const match = tCalls(page).find(([en]) => en === EN_LINE)
  assert.ok(match, "a t() call carries the exact EN line")
  assert.equal(match![1], AR_LINE, "the same call carries the exact AR line")
  assert.equal(page.split(EN_LINE).length - 1, 1, "the EN line occurs exactly once")
  assert.equal(page.split(AR_LINE).length - 1, 1, "the AR line occurs exactly once")
  assert.ok(
    [...AR_LINE].some((ch) => ch.codePointAt(0) === 0x064f),
    "the confirmed AR line carries the U+064F diacritic",
  )
})

test("guard: the page's full string set is exactly the expected set", () => {
  const expected: Array<[string, string]> = [
    ["Quote requests", "طلبات عروض السعر"],
    [EN_LINE, AR_LINE],
    [NEW_EN_INTRO, NEW_AR_INTRO],
    [
      "No quote requests yet. When a configuration needs a quote, you can send it from the editor.",
      "لا توجد طلبات عروض سعر بعد. عندما تحتاج مواصفات إلى عرض سعر، يمكنك إرسالها من المحرر.",
    ],
    ["Custom configuration", "مواصفات مخصصة"],
    ["Quantity", "الكمية"],
  ]
  const calls = tCalls(page)
  assert.equal(calls.length, expected.length, "the page carries exactly the expected number of t() pairs")
  for (const [en, ar] of expected) {
    assert.ok(
      calls.some(([e, a]) => e === en && a === ar),
      `expected pair present unchanged: ${en.slice(0, 40)}…`,
    )
  }
})
