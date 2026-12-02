import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

// Sustainability and loyalty render the shared unpublished notice, not
// fabricated certifications, partnerships, metrics, tier programs or a
// fabricated points account.

const sust = readFileSync("app/(marketing)/sustainable/page.tsx", "utf8")
const loyal = readFileSync("app/(marketing)/loyalty/page.tsx", "utf8")
const notice = readFileSync("components/content/unpublished-notice.tsx", "utf8")

test("both pages render the unpublished notice", () => {
  assert.match(sust, /UnpublishedNotice what="sustainability"/)
  assert.match(loyal, /UnpublishedNotice what="loyalty"/)
})

test("no fabricated sustainability claims remain", () => {
  for (const fake of ["One Tree Planted", "35,000", "FSC", "90%", "vetted supplier", "carbon footprint"]) {
    assert.equal(sust.includes(fake), false, `sustainable: ${fake}`)
  }
})

test("no fabricated loyalty program or account state remains", () => {
  for (const fake of ["LOYALTY_TIERS", "7500", "12,500", "Platinum", "Bronze", "useState(7500)"]) {
    assert.equal(loyal.includes(fake), false, `loyalty: ${fake}`)
  }
})

test("the new notice variants are bilingual", () => {
  assert.match(notice, /معلومات الاستدامة غير متاحة بعد/)
  assert.match(notice, /Sustainability details are not available yet/)
  assert.match(notice, /برنامج الولاء غير متاح بعد/)
  assert.match(notice, /The loyalty program is not available yet/)
})
