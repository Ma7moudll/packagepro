import { formatMoney } from "../money"

/**
 * T220m — the header instance of the editor's resolved price
 * state (reviewer decision on the T215m study's Q4: the priced
 * total sits beside the header cart button, not only in the
 * panel). DISPLAY ONLY: this module maps the state the existing
 * resolution hook (useEditorPresetQuote) already produced to
 * the text the header shows. It resolves nothing, computes no
 * price, and calls no transport — the panel footer
 * (EditorRightSidebar) renders the same state through the same
 * precedence, and this mapping mirrors that precedence exactly:
 *
 *   unpriced (quote required)  -> the product's existing
 *      "Quote required" wording, never a number;
 *   loading with no quote yet  -> the panel's pending ellipsis;
 *   a resolved quote           -> formatMoney(total, currency),
 *      the one money formatter the panel itself uses;
 *   anything else (the error / unavailable state) -> the
 *      product's existing "Price unavailable" wording.
 *
 * Every string here already exists in the product: the two
 * wordings are the panel footer's own (EditorRightSidebar),
 * and the total is the formatter's output. No new copy.
 */
export type HeaderTotalKind = "total" | "quote-required" | "unavailable" | "pending"

export interface HeaderTotalDisplay {
  kind: HeaderTotalKind
  text: string
}

type ResolvedPricingState = {
  status: "ready" | "unpriced" | "error" | "loading"
  quote: { total: number; currency: string } | null
}

export function headerTotalDisplay(pricing: ResolvedPricingState, language: string): HeaderTotalDisplay {
  const ar = language === "ar"
  if (pricing.status === "unpriced") {
    return { kind: "quote-required", text: ar ? "يتطلب عرض سعر" : "Quote required" }
  }
  if (pricing.status === "loading" && !pricing.quote) {
    return { kind: "pending", text: "…" }
  }
  if (pricing.quote) {
    return { kind: "total", text: formatMoney(pricing.quote.total, pricing.quote.currency) }
  }
  return { kind: "unavailable", text: ar ? "السعر غير متاح" : "Price unavailable" }
}
