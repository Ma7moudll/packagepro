import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

// Blog and inspirations render an honest unavailable notice, not fabricated
// posts or stock-photo galleries attributed to real third-party brands.

const blog = readFileSync("app/(marketing)/blog/page.tsx", "utf8")
const post = readFileSync("app/(marketing)/blog/[id]/page.tsx", "utf8")
const insp = readFileSync("app/(shop)/inspirations/page.tsx", "utf8")
const notice = readFileSync("components/content/unpublished-notice.tsx", "utf8")

test("all three pages render the unpublished notice", () => {
  assert.match(blog, /UnpublishedNotice what="blog"/)
  assert.match(post, /UnpublishedNotice what="blog"/)
  assert.match(insp, /UnpublishedNotice what="inspirations"/)
})

test("no fabricated posts, dates, or third-party brand attributions remain", () => {
  for (const fake of ["2024-01", "readTime", "Djuce", "unsplash.com", "placeholder.svg", "featured"]) {
    assert.equal(blog.includes(fake), false, `blog: ${fake}`)
    assert.equal(post.includes(fake), false, `post: ${fake}`)
    assert.equal(insp.includes(fake), false, `inspirations: ${fake}`)
  }
})

test("the notice is bilingual and states nothing is published yet", () => {
  assert.match(notice, /المدونة غير متاحة بعد/)
  assert.match(notice, /not available yet/)
  assert.match(notice, /useLanguage/)
})
