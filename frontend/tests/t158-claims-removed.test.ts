import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

// T158 family: marketing copy must not state facts the business cannot back.
// Same bar as tests/home-honest-claims.test.ts (homepage), applied to the
// remaining pages. Removed: ISO certification, Net 30 terms, a dedicated
// account manager, "from" prices, fake comparison products with invented
// prices and certifications, invented wholesale discount tiers and MOQ /
// prepayment policies, and "guaranteed" savings wording.

const b2b = readFileSync("app/(business)/b2b/page.tsx", "utf8")
const compare = readFileSync("app/(shop)/compare/page.tsx", "utf8")
const terms = readFileSync("app/(marketing)/terms/page.tsx", "utf8")
const wholesale = readFileSync("app/(business)/wholesale/page.tsx", "utf8")
const warehousing = readFileSync("app/(marketing)/warehousing/page.tsx", "utf8")

test("b2b page: no ISO, Net 30, account-manager, from-prices or delivery-speed claims", () => {
  for (const claim of ["ISO", "Net 30", "ccount anager", "Quality Guarantee", "Fast Delivery"]) {
    assert.equal(b2b.includes(claim), false, claim)
  }
  assert.equal(/From \d+ EGP/.test(b2b), false, "invented from-prices")
})

test("compare page starts empty - no seeded fake products with invented prices or certifications", () => {
  assert.match(compare, /useState<Product\[\]>\(\[\]\)/)
  for (const fake of ["FSC Certified", "100% Recyclable", "Biodegradable", "Premium Corrugated Boxes", "Elegant Gift Boxes"]) {
    assert.equal(compare.includes(fake), false, fake)
  }
})

test("terms page: no Net 30 promise", () => {
  assert.equal(terms.includes("Net 30"), false)
})

test("wholesale page: no invented discount tiers, calculator, MOQ or prepayment policy", () => {
  for (const claim of ["pricingTiers", "calculateWholesalePrice", "Minimum Order: 1000", "Minimum 1000 units", "Prepayment", "Save up to 25%", "توفير يصل إلى 25%", "Guaranteed discounts", "guaranteed savings", "المدخرات المضمونة"]) {
    assert.equal(wholesale.includes(claim), false, claim)
  }
})

test("warehousing page: no guaranteed-savings wording", () => {
  assert.equal(warehousing.includes("guaranteed savings"), false)
  assert.equal(warehousing.includes("المدخرات المضمونة"), false)
})
