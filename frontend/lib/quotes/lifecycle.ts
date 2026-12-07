// Batch T211m — roadmap step 2 (T205m §5.3.2): framework-free
// helpers for the managed-sourcing quote lifecycle — status
// labels, the customer-facing meaning of each state, and the
// admin compose draft's validation + arithmetic preview. The
// arithmetic mirrors the backend's composeQuoteTotals
// (backend/src/modules/quotes/quote.service.ts) so the admin
// sees the figures the server will compute; the server remains
// the only authority — it recomputes every total on compose.
// Arabic strings are SUGGESTIONS for Mahmoud's review.

import type { ComposeQuotePaymentTermsBody, QuoteLineItem, QuoteRequestStatus, QuoteStatus } from "../api/quotes"

export type Language = "en" | "ar"

export const QUOTE_REQUEST_STATUSES: QuoteRequestStatus[] = [
  "REQUESTED",
  "IN_REVIEW",
  "SOURCING",
  "QUOTED",
  "ACCEPTED",
  "DECLINED",
  "EXPIRED",
]

const REQUEST_STATUS_LABELS: Record<QuoteRequestStatus, { en: string; ar: string }> = {
  REQUESTED: { en: "Requested", ar: "تم الطلب" },
  IN_REVIEW: { en: "In review", ar: "قيد المراجعة" },
  SOURCING: { en: "Sourcing", ar: "جارٍ التوريد" },
  QUOTED: { en: "Quoted", ar: "تم إرسال عرض السعر" },
  ACCEPTED: { en: "Accepted", ar: "تم القبول" },
  DECLINED: { en: "Declined", ar: "تم الرفض" },
  EXPIRED: { en: "Expired", ar: "انتهت الصلاحية" },
}

const QUOTE_STATUS_LABELS: Record<QuoteStatus, { en: string; ar: string }> = {
  DRAFT: { en: "Draft", ar: "مسودة" },
  ISSUED: { en: "Issued", ar: "مُصدر" },
  ACCEPTED: { en: "Accepted", ar: "تم القبول" },
  DECLINED: { en: "Declined", ar: "تم الرفض" },
  EXPIRED: { en: "Expired", ar: "انتهت الصلاحية" },
}

export function requestStatusLabel(status: string, language: Language): string {
  const label = REQUEST_STATUS_LABELS[status as QuoteRequestStatus]
  return label ? label[language] : status
}

export function quoteStatusLabel(status: string, language: Language): string {
  const label = QUOTE_STATUS_LABELS[status as QuoteStatus]
  return label ? label[language] : status
}

/** What the customer can do next, stated plainly. Accepting a
 *  quote in this step records the acceptance; it does not place
 *  an order (roadmap step 4) — the copy says so where the action
 *  is offered. */
export function customerCanRespond(status: string, quoteStatus: string | null | undefined): boolean {
  return status === "QUOTED" && quoteStatus === "ISSUED"
}

// ---------------------------------------------------------------------------
// The admin compose draft (mirrors validateComposeQuoteInput +
// composeQuoteTotals in the backend service)
// ---------------------------------------------------------------------------

export interface QuoteLineDraft {
  label: string
  quantity: string
  unitCost: string
}

export interface ComposeDraft {
  lines: QuoteLineDraft[]
  marginRate: string
  validUntil: string
  // Mission Stage 4.1: payment terms authored with the quote.
  // An empty basis means "no terms composed" — the server then
  // refuses to ISSUE the quote (no default is invented). A note
  // without a numeric basis is invalid (the deposit gate must
  // never depend on free text alone).
  termsBasis: "" | "percent_of_total" | "fixed_amount"
  termsPercent: string
  termsFixedAmount: string
  termsNote: string
}

export const emptyTermsDraft = { termsBasis: "" as const, termsPercent: "", termsFixedAmount: "", termsNote: "" }

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

function isTwoDp(value: number): boolean {
  return Math.round(value * 100) / 100 === value
}

function isFourDp(value: number): boolean {
  return Math.round(value * 10000) / 10000 === value
}

/** Returns the first broken rule's message, or null when the
 *  draft is one the backend will accept. */
export function validateComposeDraft(draft: ComposeDraft): string | null {
  if (draft.lines.length < 1 || draft.lines.length > 50) {
    return "lineItems must be an array of 1 to 50 cost lines"
  }
  for (const [index, line] of draft.lines.entries()) {
    if (line.label.trim().length === 0 || line.label.length > 200) {
      return `lineItems[${index}].label must be a non-empty string of at most 200 characters`
    }
    const quantity = Number(line.quantity)
    if (!Number.isInteger(quantity) || quantity < 1) {
      return `lineItems[${index}].quantity must be a positive integer`
    }
    const unitCost = Number(line.unitCost)
    if (line.unitCost.trim() === "" || !Number.isFinite(unitCost) || unitCost < 0) {
      return `lineItems[${index}].unitCost must be a number (EGP, 0 or more)`
    }
    if (!isTwoDp(unitCost)) {
      return `lineItems[${index}].unitCost may have at most 2 decimal places`
    }
  }
  const marginRate = Number(draft.marginRate)
  if (draft.marginRate.trim() === "" || !Number.isFinite(marginRate) || marginRate < 0 || marginRate >= 100) {
    return "marginRate must be a number (a fraction, 0 or more)"
  }
  if (!isFourDp(marginRate)) {
    return "marginRate may have at most 4 decimal places"
  }
  if ((draft.termsNote ?? "").trim() !== "" && (draft.termsBasis ?? "") === "") {
    return "paymentTerms.note cannot stand alone — choose a numeric basis (percent or fixed amount) for the deposit"
  }
  if (draft.termsBasis === "percent_of_total") {
    const percent = Number(draft.termsPercent)
    if ((draft.termsPercent ?? "").trim() === "" || !Number.isFinite(percent) || percent <= 0 || percent > 100) {
      return "paymentTerms.percent must be a number in (0, 100]"
    }
    if (!isFourDp(percent)) return "paymentTerms.percent may have at most 4 decimal places"
  }
  if (draft.termsBasis === "fixed_amount") {
    const fixed = Number(draft.termsFixedAmount)
    if ((draft.termsFixedAmount ?? "").trim() === "" || !Number.isFinite(fixed) || fixed <= 0) {
      return "paymentTerms.fixedAmount must be a number greater than 0"
    }
    if (!isTwoDp(fixed)) return "paymentTerms.fixedAmount may have at most 2 decimal places"
  }
  if (!draft.validUntil) {
    return "validUntil is required — the quote validity is set explicitly, never defaulted"
  }
  if (Number.isNaN(new Date(draft.validUntil).getTime())) {
    return "validUntil must be a valid date"
  }
  return null
}

/** The figures the server will compute for a valid draft, for
 *  the admin's preview. Returns null for an invalid draft. */
export function composeDraftTotals(
  draft: ComposeDraft,
  requestQuantity: number,
): { subtotal: number; marginAmount: number; totalPrice: number; unitPrice: number } | null {
  if (validateComposeDraft(draft) !== null) return null
  const lineItems: QuoteLineItem[] = draft.lines.map((line) => ({
    label: line.label,
    quantity: Number(line.quantity),
    unitCost: Number(line.unitCost),
  }))
  const marginRate = Number(draft.marginRate)
  const subtotal = round2(lineItems.reduce((sum, line) => sum + round2(line.quantity * line.unitCost), 0))
  const marginAmount = round2(subtotal * marginRate)
  const totalPrice = round2(subtotal + marginAmount)
  const unitPrice = round2(totalPrice / requestQuantity)
  return { subtotal, marginAmount, totalPrice, unitPrice }
}

function composeDraftTerms(draft: ComposeDraft): ComposeQuotePaymentTermsBody | null {
  const basis = draft.termsBasis ?? ""
  if (basis === "") return null
  return {
    basis,
    ...(basis === "percent_of_total" ? { percent: Number(draft.termsPercent) } : {}),
    ...(basis === "fixed_amount" ? { fixedAmount: Number(draft.termsFixedAmount) } : {}),
    note: (draft.termsNote ?? "").trim() === "" ? null : draft.termsNote,
  }
}

export function composeDraftToBody(draft: ComposeDraft): {
  lineItems: QuoteLineItem[]
  marginRate: number
  validUntil: string
  paymentTerms: ComposeQuotePaymentTermsBody | null
} {
  return {
    lineItems: draft.lines.map((line) => ({
      label: line.label,
      quantity: Number(line.quantity),
      unitCost: Number(line.unitCost),
    })),
    marginRate: Number(draft.marginRate),
    validUntil: new Date(draft.validUntil).toISOString(),
    paymentTerms: composeDraftTerms(draft),
  }
}
