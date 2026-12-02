/**
 * Batch T135b — samples honesty. Original leg: the
 * page showed a success toast for an order nobody
 * received; closed-by-default flag and gated
 * promises fixed that. Dec 2 revision: the page
 * still presented 8 invented products with
 * invented prices and a pack price behind the
 * disabled button, so the fabricated catalogue
 * was removed entirely — the page now renders
 * the shared UnpublishedNotice (same treatment
 * as blog and inspirations). The closed-state
 * flag remains the source of truth for the day a
 * real sample flow exists.
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { SAMPLE_REQUESTS_OPEN, sampleRequestNotice } from "../lib/samples/sample-request.ts"

test("sample requests are closed by default", () => {
  assert.equal(SAMPLE_REQUESTS_OPEN, false)
})

test("the not-open notice is exact in English and present in Arabic", () => {
  assert.deepEqual(sampleRequestNotice("en"), { title: "Sample requests are not open yet", description: "Nothing has been submitted." })
  const ar = sampleRequestNotice("ar")
  assert.equal(ar.title, "طلب العينات غير متاح بعد")
  assert.equal(ar.description, "لم يتم إرسال أي طلب.")
})

const page = readFileSync(new URL("../app/(shop)/samples/page.tsx", import.meta.url), "utf8")
const notice = readFileSync(new URL("../components/content/unpublished-notice.tsx", import.meta.url), "utf8")

test("the page renders the shared unpublished notice and nothing else", () => {
  assert.match(page, /UnpublishedNotice what="samples"/)
  assert.ok(page.trim().split("\n").length <= 12, "the page is a thin notice wrapper")
})

test("no fabricated products, prices, pack price, or stock photos remain", () => {
  for (const fake of ["sampleProducts", "SAMPLE_PACK_PRICE", "unsplash.com", "Corrugated Mailer", "Kraft Paper Bag", "Folding Carton"]) {
    assert.equal(page.includes(fake), false, fake)
  }
  assert.ok(!/\d+ (EGP|جنيه)/.test(page), "no rendered price strings")
})

test("the samples notice is bilingual and states nothing is listed yet", () => {
  assert.match(notice, /طلب العينات غير متاح بعد/)
  assert.match(notice, /Sample packs are not available yet/)
})

test("no success claim and no backend call in the page", () => {
  assert.ok(!page.includes("Order Submitted"))
  assert.ok(!page.includes("تم إرسال الطلب"))
  assert.ok(!page.includes("fetch("))
  assert.ok(!page.includes("apiClient"))
})
