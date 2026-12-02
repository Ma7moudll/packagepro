import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
  FOOTER_STRINGS,
  copyrightLine,
  footerText,
} from "../components/layout/footer-strings.ts"

// T86 — the footer's strings leave the component and live
// in one table. Assertions are exact outcomes: the English
// column equals the footer's pre-T86 hard-coded text string
// for string (so the English output provably does not
// change), every key has an Arabic string, the contact
// block still holds the current dummy values (no invented
// data), and the copyright year is computed.

const ORIGINAL_EN: Record<string, string> = {
  tagline:
    "Premium packaging solutions for businesses and events. Quality materials, custom designs, and exceptional service.",
  quickLinks: "Quick Links",
  products: "Products",
  industries: "Industries",
  wholesale: "Wholesale",
  templates: "Templates",
  sendBrief: "Send Brief",
  samples: "Samples",
  inspirations: "Inspirations",
  solutions: "Solutions",
  b2bPortal: "B2B Portal",
  whiteLabel: "White Label",
  warehousing: "Warehousing",
  flexiblePayments: "Flexible Payments",
  sustainability: "Sustainability",
  contactInfo: "Contact Info",
  newsletter: "Newsletter",
  emailPlaceholder: "Your email",
  subscribe: "Subscribe",
  privacyPolicy: "Privacy Policy",
  termsOfService: "Terms of Service",
  shippingInfo: "Shipping Info",
}

test("every footer key has both languages, and the English equals the pre-T86 hard-coded text exactly", () => {
  assert.deepEqual(Object.keys(FOOTER_STRINGS).sort(), Object.keys(ORIGINAL_EN).sort())
  for (const [key, en] of Object.entries(ORIGINAL_EN)) {
    assert.equal(FOOTER_STRINGS[key as keyof typeof FOOTER_STRINGS].en, en, key)
    const ar = FOOTER_STRINGS[key as keyof typeof FOOTER_STRINGS].ar
    assert.ok(typeof ar === "string" && ar.length > 0, `${key} has an Arabic string`)
    assert.equal(footerText(key as keyof typeof FOOTER_STRINGS, "en"), en, key)
    assert.equal(footerText(key as keyof typeof FOOTER_STRINGS, "ar"), ar, key)
  }
})

test("no dummy contact values exist anywhere in the footer code", () => {
  const strings = readFileSync(new URL("../components/layout/footer-strings.ts", import.meta.url), "utf8")
  const component = readFileSync(new URL("../components/layout/footer.tsx", import.meta.url), "utf8")
  for (const dummy of ["+1 (555) 123-4567", "info@packagepro.com", "123 Business St", "SITE_CONTACT"]) {
    assert.equal(strings.includes(dummy), false, `footer-strings: ${dummy}`)
    assert.equal(component.includes(dummy), false, `footer.tsx: ${dummy}`)
  }
})

test("the copyright line takes its year from the caller, in both languages", () => {
  assert.equal(copyrightLine("en", 2026), "© 2026 PackagePro. All rights reserved.")
  assert.equal(copyrightLine("ar", 2026), "© 2026 PackagePro. جميع الحقوق محفوظة.")
  assert.equal(copyrightLine("en", 2031), "© 2031 PackagePro. All rights reserved.")
})

test("the footer component uses the provider and the table, and no hard-coded strings remain", () => {
  const src = readFileSync(new URL("../components/layout/footer.tsx", import.meta.url), "utf8")
  assert.ok(src.includes("useLanguage"), "footer reads the language provider")
  assert.ok(src.includes("footerText("), "footer renders through the table")
  assert.ok(src.includes("resolveSiteContact"), "contact values come from the saved setting via the resolver")
  assert.ok(src.includes("getFullYear()"), "the year is computed")
  assert.ok(!src.includes("© 2024"), "the typed 2024 line is gone")
  for (const leftover of [">Quick Links<", ">Subscribe<", 'placeholder="Your email"', "123 Business St"]) {
    assert.ok(!src.includes(leftover), `leftover removed: ${leftover}`)
  }
})
