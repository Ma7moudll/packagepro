import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

// T245 - the dummy US contact values must not ship on any public page.
// Source pin only (not a render); the renders are in the T245 report.
const PAGES = [
  "app/(marketing)/contact/page.tsx",
  "app/(marketing)/terms/page.tsx",
  "app/(marketing)/privacy/page.tsx",
  "app/(marketing)/support/page.tsx",
  "app/(business)/b2b/page.tsx",
]
const FAKE = [/\(555\)/, /911-PACK/, /123 Business Street/, /City, State 12345/]
// T246 - unverified emails and hours (user: "not real", WhatsApp 15:18).
const FAKE2 = [/@packagepro\.com/, /\bEST\b/, /8:00 AM/, /9:00 AM - [45]:00 PM/, /Business Hours|Support Hours/, /5-7 business days/, /300 DPI/]

for (const p of PAGES) {
  test(`no placeholder phone/address in ${p}`, () => {
    const src = readFileSync(new URL(`../${p}`, import.meta.url), "utf8")
    for (const re of [...FAKE, ...FAKE2]) assert.doesNotMatch(src, re)
  })
}

test("T246 org JSON-LD has no contactPoint with placeholder phone/email", () => {
  const src = readFileSync(new URL("../lib/seo.tsx", import.meta.url), "utf8")
  assert.doesNotMatch(src, /contactPoint/)
  assert.doesNotMatch(src, /@packagepro\.com/)
  assert.doesNotMatch(src, /XXX|telephone|openingHours|PostalAddress/)
})

test("T246 /contact has no FAQ block", () => {
  const src = readFileSync(new URL("../app/(marketing)/contact/page.tsx", import.meta.url), "utf8")
  assert.doesNotMatch(src, /Frequently Asked Questions/)
})

test("negative control: the patterns match the old values", () => {
  assert.match("+1 (555) 123-4567", FAKE[0])
  assert.match("Emergency Hotline: +1 (555) 911-PACK", FAKE[1])
  assert.match("123 Business Street", FAKE[2])
})
