import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

// T247 - unproven shipping/turnaround/reply-time claims, fake social links and
// dead contact buttons must not ship. Source pin only (renders are in the report).
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8")

test("/shipping has no invented rates, zones or times", () => {
  const s = read("app/(marketing)/shipping/page.tsx")
  assert.doesNotMatch(s, /\$\d|business days|Zone \d|Canada|Mexico|United Kingdom|Australia|Free (Standard|Express)|9 AM/)
  assert.match(s, /coming soon/i)
})

test("/faq has no shipping/turnaround/MOQ/format claims", () => {
  const s = read("app/(marketing)/faq/page.tsx")
  assert.doesNotMatch(s, /continental US|overnight|5-7 business|2-3 (business )?days|rush|300 DPI|25 pieces|100-1000|24-48/i)
  assert.match(s, /Fawry/) // control: file still parses the kept content
})

test("no 'within 24 hours' reply promise anywhere in the pages and intake form", () => {
  for (const p of [
    "app/brief/page.tsx", "app/(business)/b2b/page.tsx", "app/(marketing)/support/page.tsx",
    "app/(marketing)/warehousing/page.tsx", "app/(customer)/designs/[id]/expert-check/page.tsx",
    "components/forms/intake-form.tsx",
  ]) {
    const s = read(p)
    assert.doesNotMatch(s, /within 24 hours|خلال 24 ساعة|\(24 hours\)|\(24 ساعة\)/, p)
  }
})

test("no fake social links or twitter handle default", () => {
  const s = read("lib/seo.tsx")
  assert.doesNotMatch(s, /sameAs|facebook\.com\/packagepro|twitter\.com\/packagepro|linkedin\.com\/company\/packagepro|"@packagepro"/)
})

test("/contact has no dead WhatsApp/Schedule buttons", () => {
  const s = read("app/(marketing)/contact/page.tsx")
  assert.doesNotMatch(s, /WhatsApp Us Now|Schedule a Call/)
})

test("T248 /faq has no ISO certification claim and no dead WhatsApp CTA", () => {
  const s = read("app/(marketing)/faq/page.tsx")
  assert.doesNotMatch(s, /ISO ?9001|certified for quality|WhatsApp Us/)
  assert.match(s, /href="\/contact"/) // the working Contact Support link stays
})

test("T251 /faq has no EGP prices, discount thresholds, tracking, certification or material claims", () => {
  const s = read("app/(marketing)/faq/page.tsx")
  assert.doesNotMatch(s, /EGP|4,000|1,350|800-|500\+|tracking number|certified|food safety|biodegradable|eco-friendly|volume discount|kraft|duplex/i)
  assert.match(s, /Fawry/)
  assert.match(s, /How is pricing calculated/)
})

test("negative control", () => {
  assert.match("Standard shipping takes 5-7 business days within the continental US", /continental US/)
})

test("T249 /warehousing and /expert-check have no fake submit or success toast", () => {
  for (const p of ["app/(marketing)/warehousing/page.tsx", "app/(customer)/designs/[id]/expert-check/page.tsx"]) {
    const s = read(p)
    assert.doesNotMatch(s, /toast|useToast|Request Submitted|handleRequest|Here you would send/, p)
    assert.match(s, /Coming soon/, p)
  }
})
