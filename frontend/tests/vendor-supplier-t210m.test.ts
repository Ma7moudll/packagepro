// Batch T210m — roadmap step 1 (T205m §5.3.1): the supplier
// model extension's admin maintenance surface. The pure helpers
// (behaviour) and the wiring (source pins). The vendor,
// capability and price-tier values in this file are fixtures,
// not business data. The price list is an INTERNAL admin
// surface: the last legs pin that no customer-facing API module
// gained a reference to it.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
  classificationLabel,
  statusLabel,
  tierRangeLabel,
  validateCapabilityDraft,
  validateTierDraft,
  type VendorPriceTierDraft,
} from "../lib/admin/vendor-supplier.ts"

const validTier: VendorPriceTierDraft = {
  productId: "prod-1",
  materialCode: "MAT-1",
  minQuantity: "100",
  maxQuantity: "499",
  unitCost: "12.50",
  leadTimeDays: "5",
  validFrom: "",
  validUntil: "",
  isActive: true,
}

test("classification and status labels read in both languages, with an honest unset label", () => {
  assert.equal(classificationLabel("PRIMARY", "en"), "Primary")
  assert.equal(classificationLabel("SPECIALIZED", "en"), "Specialized")
  assert.equal(classificationLabel(null, "en"), "Not classified")
  assert.equal(classificationLabel(undefined, "en"), "Not classified")
  assert.equal(statusLabel("verified", "en"), "Verified")
  assert.equal(statusLabel("pending", "en"), "Pending verification")
  assert.equal(statusLabel("suspended", "en"), "Suspended")
  // Arabic strings are suggestions for Mahmoud's review.
  assert.equal(classificationLabel("PRIMARY", "ar"), "أساسي")
  assert.equal(statusLabel("verified", "ar"), "موثّق")
})

test("the tier range label names bounded and open-ended ranges", () => {
  assert.equal(tierRangeLabel({ minQuantity: 100, maxQuantity: 499 }, "en"), "100 – 499 units")
  assert.equal(tierRangeLabel({ minQuantity: 500, maxQuantity: null }, "en"), "500+ units")
})

test("a complete tier draft validates; each broken rule is refused with its reason", () => {
  assert.equal(validateTierDraft(validTier), null)
  assert.match(validateTierDraft({ ...validTier, minQuantity: "0" }) ?? "", /minQuantity/)
  assert.match(validateTierDraft({ ...validTier, minQuantity: "abc" }) ?? "", /minQuantity/)
  assert.match(validateTierDraft({ ...validTier, maxQuantity: "50" }) ?? "", /maxQuantity/)
  assert.match(validateTierDraft({ ...validTier, unitCost: "" }) ?? "", /unitCost/)
  assert.match(validateTierDraft({ ...validTier, unitCost: "1.234" }) ?? "", /unitCost/)
  assert.match(validateTierDraft({ ...validTier, unitCost: "-1" }) ?? "", /unitCost/)
  assert.match(validateTierDraft({ ...validTier, leadTimeDays: "2.5" }) ?? "", /leadTimeDays/)
  assert.match(
    validateTierDraft({ ...validTier, validFrom: "2026-02-01", validUntil: "2026-01-01" }) ?? "",
    /validUntil/,
  )
  // An open-ended tier (blank max) and blank optional fields are fine.
  assert.equal(validateTierDraft({ ...validTier, maxQuantity: "", leadTimeDays: "" }), null)
})

test("a capability draft needs at least one of product, box type or family, and a known family", () => {
  assert.equal(validateCapabilityDraft({ productId: "prod-1", boxType: "", pricingFamily: "", materialCode: "" }), null)
  assert.equal(validateCapabilityDraft({ productId: "", boxType: "mailer-box", pricingFamily: "", materialCode: "" }), null)
  assert.equal(validateCapabilityDraft({ productId: "", boxType: "", pricingFamily: "box", materialCode: "" }), null)
  assert.match(validateCapabilityDraft({ productId: "", boxType: "", pricingFamily: "", materialCode: "" }) ?? "", /at least one of/)
  assert.match(validateCapabilityDraft({ productId: "", boxType: "", pricingFamily: "crate", materialCode: "" }) ?? "", /pricingFamily/)
})

test("a capability draft may be material-only (Phase B: the material dimension is a scope of its own)", () => {
  assert.equal(validateCapabilityDraft({ productId: "", boxType: "", pricingFamily: "", materialCode: "corrugated-kraft" }), null)
})

test("wiring: the vendors page mounts the supplier editor and the admin API carries the new endpoints", () => {
  const page = readFileSync(new URL("../app/admin/vendors/page.tsx", import.meta.url), "utf8")
  assert.match(page, /VendorSupplierEditor/)
  assert.match(page, /classificationLabel/)
  const api = readFileSync(new URL("../lib/api/admin.ts", import.meta.url), "utf8")
  for (const fragment of [
    "/supplier`",
    "/supplier-profile`",
    "/capabilities`",
    "/price-tiers`",
    "monthlyCapacity",
  ]) {
    assert.ok(api.includes(fragment), `admin API is missing ${fragment}`)
  }
})

test("boundary: no customer-facing API module references the supplier price list", () => {
  for (const file of ["catalog.ts", "pricing.ts", "checkout.ts", "cart.ts", "vendors.ts"]) {
    const source = readFileSync(new URL(`../lib/api/${file}`, import.meta.url), "utf8")
    assert.ok(!source.includes("price-tiers"), `${file} must not reference price-tiers`)
    assert.ok(!source.includes("VendorPriceTier"), `${file} must not reference VendorPriceTier`)
    assert.ok(!source.includes("unitCost"), `${file} must not reference unitCost`)
  }
})
