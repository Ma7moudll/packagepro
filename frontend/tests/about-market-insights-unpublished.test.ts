import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

// About and market-insights render the shared unpublished notice, not
// invented people, company history, metrics, or market data.

const about = readFileSync("app/(marketing)/about/page.tsx", "utf8")
const insights = readFileSync("app/(marketing)/market-insights/page.tsx", "utf8")
const notice = readFileSync("components/content/unpublished-notice.tsx", "utf8")

test("both pages render the unpublished notice", () => {
  assert.match(about, /UnpublishedNotice what="about"/)
  assert.match(insights, /UnpublishedNotice what="market-insights"/)
})

test("no invented people, history, or company metrics remain", () => {
  for (const fake of ["Sarah Johnson", "Michael Chen", "Emily Rodriguez", "began in 2015", "10M+", "500+", "99%", "15+ years", "placeholder.svg"]) {
    assert.equal(about.includes(fake), false, `about: ${fake}`)
  }
})

test("no invented market data remains", () => {
  for (const fake of ["Nile Factory", "Corrugated Cardboard", "Kraft Paper", "+12%", "market:", "growth:"]) {
    assert.equal(insights.includes(fake), false, `insights: ${fake}`)
  }
})

test("the new notice variants are bilingual", () => {
  assert.match(notice, /معلومات الشركة غير متاحة بعد/)
  assert.match(notice, /Company details are not available yet/)
  assert.match(notice, /تحليلات السوق غير متاحة بعد/)
  assert.match(notice, /Market insights are not available yet/)
})
