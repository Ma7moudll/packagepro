// Batch T210m — roadmap step 1 (T205m §5.3.1): pure helpers
// for the admin supplier-profile maintenance (the vendor's
// classification, verification status, monthly capacity,
// capabilities and internal price list). Framework-free and
// unit-tested. The data itself arrives from the backend admin
// endpoints; nothing is hardcoded here. The price list is an
// INTERNAL admin surface — these helpers are imported only by
// the admin vendors page and its editor component, never by a
// customer-facing module. Arabic strings are suggestions for
// Mahmoud's review, not native-reviewed.

export type VendorClassification = "PRIMARY" | "SECONDARY" | "SPECIALIZED"

export const VENDOR_CLASSIFICATIONS: VendorClassification[] = ["PRIMARY", "SECONDARY", "SPECIALIZED"]
export const VENDOR_STATUSES = ["pending", "verified", "suspended"] as const
export type VendorStatus = (typeof VENDOR_STATUSES)[number]
export const PRICING_FAMILIES = ["box", "bag", "label"] as const

export interface VendorCapabilityRow {
  id?: string
  productId: string | null
  boxType: string | null
  pricingFamily: string | null
  /** Phase B (DEC-1): the material dimension. Null on a stored
   *  row = material capability unverified — never a wildcard. */
  materialCode: string | null
  isActive: boolean
}

export interface VendorPriceTierRow {
  id: string
  productId: string | null
  materialCode: string | null
  minQuantity: number
  maxQuantity: number | null
  unitCost: number
  leadTimeDays: number | null
  validFrom: string
  validUntil: string | null
  isActive: boolean
}

export interface VendorSupplierView {
  vendorId: string
  classification: VendorClassification | null
  status: string
  monthlyCapacity: number | null
  capabilities: VendorCapabilityRow[]
  priceTiers: VendorPriceTierRow[]
}

/** Draft shapes edited in the supplier editor (text inputs). */
export interface VendorPriceTierDraft {
  productId: string
  materialCode: string
  minQuantity: string
  maxQuantity: string
  unitCost: string
  leadTimeDays: string
  validFrom: string
  validUntil: string
  isActive: boolean
}

export interface VendorCapabilityDraft {
  productId: string
  boxType: string
  pricingFamily: string
  materialCode: string
}

export function classificationLabel(
  value: VendorClassification | string | null | undefined,
  language: string,
): string {
  if (language === "ar") {
    switch (value) {
      case "PRIMARY":
        return "أساسي"
      case "SECONDARY":
        return "ثانوي"
      case "SPECIALIZED":
        return "متخصص"
      default:
        return "غير مصنّف"
    }
  }
  switch (value) {
    case "PRIMARY":
      return "Primary"
    case "SECONDARY":
      return "Secondary"
    case "SPECIALIZED":
      return "Specialized"
    default:
      return "Not classified"
  }
}

export function statusLabel(value: string | null | undefined, language: string): string {
  if (language === "ar") {
    switch (value) {
      case "verified":
        return "موثّق"
      case "suspended":
        return "موقوف"
      default:
        return "بانتظار التوثيق"
    }
  }
  switch (value) {
    case "verified":
      return "Verified"
    case "suspended":
      return "Suspended"
    default:
      return "Pending verification"
  }
}

/** "100 – 499 units" for a bounded range, "500+ units" when open-ended. */
export function tierRangeLabel(
  tier: { minQuantity: number; maxQuantity: number | null },
  language: string,
): string {
  const units = language === "ar" ? "وحدة" : "units"
  return tier.maxQuantity === null
    ? `${tier.minQuantity}+ ${units}`
    : `${tier.minQuantity} – ${tier.maxQuantity} ${units}`
}

function isTwoDp(value: number): boolean {
  return Math.round(value * 100) / 100 === value
}

/**
 * Mirrors the backend tier validation (vendor-supplier.service)
 * so the editor refuses the same drafts the server would, with
 * the field named. Returns null when the draft is valid.
 */
export function validateTierDraft(draft: VendorPriceTierDraft): string | null {
  const minQuantity = Number(draft.minQuantity)
  if (draft.minQuantity.trim() === "" || !Number.isInteger(minQuantity) || minQuantity < 1) {
    return "minQuantity must be a positive integer"
  }
  if (draft.maxQuantity.trim() !== "") {
    const maxQuantity = Number(draft.maxQuantity)
    if (!Number.isInteger(maxQuantity) || maxQuantity < minQuantity) {
      return "maxQuantity must be an integer at or above minQuantity, or blank (open-ended)"
    }
  }
  const unitCost = Number(draft.unitCost)
  if (draft.unitCost.trim() === "" || !Number.isFinite(unitCost) || unitCost < 0) {
    return "unitCost must be a number (EGP, 0 or more)"
  }
  if (!isTwoDp(unitCost)) {
    return "unitCost may have at most 2 decimal places"
  }
  if (draft.leadTimeDays.trim() !== "") {
    const leadTimeDays = Number(draft.leadTimeDays)
    if (!Number.isInteger(leadTimeDays) || leadTimeDays < 0) {
      return "leadTimeDays must be a non-negative integer or blank"
    }
  }
  if (draft.validFrom !== "" && draft.validUntil !== "" && draft.validUntil <= draft.validFrom) {
    return "validUntil must be after validFrom"
  }
  return null
}

/** Mirrors the backend capability rule: at least one key (a
 *  material code alone is a valid scope — Phase B), a known family. */
export function validateCapabilityDraft(draft: VendorCapabilityDraft): string | null {
  const hasProduct = draft.productId.trim() !== ""
  const hasBoxType = draft.boxType.trim() !== ""
  const hasFamily = draft.pricingFamily.trim() !== ""
  const hasMaterial = draft.materialCode.trim() !== ""
  if (!hasProduct && !hasBoxType && !hasFamily && !hasMaterial) {
    return "a capability must name at least one of productId, boxType, pricingFamily, materialCode"
  }
  if (hasFamily && !(PRICING_FAMILIES as readonly string[]).includes(draft.pricingFamily.trim())) {
    return `pricingFamily must be one of ${PRICING_FAMILIES.join(", ")}`
  }
  return null
}

/** Convert a validated tier draft into the API body. */
export function tierDraftToBody(draft: VendorPriceTierDraft): Record<string, unknown> {
  const blank = (value: string) => (value.trim() === "" ? null : value.trim())
  return {
    productId: blank(draft.productId),
    materialCode: blank(draft.materialCode),
    minQuantity: Number(draft.minQuantity),
    maxQuantity: draft.maxQuantity.trim() === "" ? null : Number(draft.maxQuantity),
    unitCost: Number(draft.unitCost),
    leadTimeDays: draft.leadTimeDays.trim() === "" ? null : Number(draft.leadTimeDays),
    validFrom: blank(draft.validFrom),
    validUntil: blank(draft.validUntil),
    isActive: draft.isActive,
  }
}

export function tierRowToDraft(tier: VendorPriceTierRow): VendorPriceTierDraft {
  return {
    productId: tier.productId ?? "",
    materialCode: tier.materialCode ?? "",
    minQuantity: String(tier.minQuantity),
    maxQuantity: tier.maxQuantity === null ? "" : String(tier.maxQuantity),
    unitCost: String(tier.unitCost),
    leadTimeDays: tier.leadTimeDays === null ? "" : String(tier.leadTimeDays),
    validFrom: tier.validFrom ? tier.validFrom.slice(0, 10) : "",
    validUntil: tier.validUntil ? tier.validUntil.slice(0, 10) : "",
    isActive: tier.isActive,
  }
}

export const emptyTierDraft: VendorPriceTierDraft = {
  productId: "",
  materialCode: "",
  minQuantity: "",
  maxQuantity: "",
  unitCost: "",
  leadTimeDays: "",
  validFrom: "",
  validUntil: "",
  isActive: true,
}
