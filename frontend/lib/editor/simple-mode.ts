// Batch T34 Part 2 — "simple mode" inside the existing
// editor (not the separate /simple-editor page from
// batch T31). When simple mode is on, the editor hides
// the panels the batch T31 gap list identified as the
// over-complex surface:
//
// - whole left-sidebar sections: tools (code
//   generators, AI tools, template authoring), brand
//   (brand kit), layers (the layers panel);
// - inside the remaining sections: the logo panel,
//   the patterns panel, the customer template library,
//   the text-templates and library/icons tabs;
// - on the right: the Advanced Options accordion, the
//   board specification panel inside Material, and the
//   price tab (PriceCalculator).
//
// What stays is the guided core: product, size,
// material, upload, stock images, basic text and basic
// shapes. Templates stay apply-only for customers in
// every mode — simple mode hides the customer template
// library panel outright, and template authoring stays
// behind the existing admin check in the full mode.
//
// This module holds the labels and the hidden sets so
// the sidebars and the tests share one source. The
// mode itself lives in the design store's UI state
// (ui.simpleMode); whether the toggle exists at all is
// the flag in simple-mode-flags.ts.

export const SIMPLE_MODE_LABELS = {
  toggle: { en: "Simple mode", ar: "الوضع البسيط" },
  on: { en: "Simple", ar: "بسيط" },
  off: { en: "Full", ar: "كامل" },
  // Batch T40 step 57: plain customer wording that
  // replaces the readiness status line in simple mode.
  // It makes no claim about production readiness and
  // names no price.
  statusLine: {
    // Batch T41 step 64: reworded against the pricing
    // states in useEditorPresetQuote — a numeric price
    // appears only in its "ready" state; quote-required
    // products are "unpriced" (no price is shown in the
    // editor at all) and a failed call is "error". The
    // line therefore promises the price OR the next
    // step, not a shown price.
    en: "Your preview updates as you design. The price or the next step appears when your design is complete.",
    ar: "تتحدث المعاينة أثناء التصميم. يظهر السعر أو الخطوة التالية عندما يكتمل تصميمك.",
  },
  // Batch T41 step 64: the plain form of the full UI's
  // stale-geometry state (dielineStatus "stored" —
  // geometry kept from an earlier version, in the
  // sidebar's dieline status line).
  staleLine: {
    en: "This preview was made with an earlier size. Check the measurements before you order.",
    ar: "أُعدت هذه المعاينة بمقاس سابق. تحقق من المقاسات قبل الطلب.",
  },
  // Batch T40 step 58: row titles for the single
  // configuration list shown in simple mode.
  configuration: { en: "Configuration", ar: "الإعدادات" },
  size: { en: "Size (mm)", ar: "المقاس (ملم)" },
  material: { en: "Material", ar: "المادة" },
  print: { en: "Print coverage", ar: "تغطية الطباعة" },
  // Batch T46 step 66 — PROPOSED, LOCAL, not approved:
  // the control that expands the product picker in
  // simple mode when no product was chosen before the
  // editor opened (the T44 proposal, option A).
  changeProduct: { en: "Change product", ar: "تغيير المنتج" },
  // Batch T41 step 61: the plain next step shown under
  // a "Quote required" footer in simple mode. It names
  // no timing and no price.
  // Batch T42 step 65: the plain line under the
  // footer's "Price unavailable" state. Both next steps
  // it names exist in that state: the Retry price button
  // (pricing.retry in the footer) and Continue, which
  // the footer disables only for quote-required
  // products, not for a failed price call.
  priceNote: {
    en: "We could not load the price just now. Use Retry price to try again, or press Continue to carry on.",
    ar: "تعذر تحميل السعر الآن. استخدم زر إعادة حساب السعر للمحاولة مرة أخرى، أو اضغط متابعة الطلب للمتابعة.",
  },
  quoteNote: {
    en: "Our team will review your design and send you a price.",
    ar: "سيراجع فريقنا تصميمك ويرسل إليك السعر.",
  },
  sizeUnavailable: {
    en: "This size is not available for this product.",
    ar: "هذا المقاس غير متاح لهذا المنتج.",
  },
} as const

/**
 * The catalogue entry mechanism the editor page already
 * supports: a product page opens /editor?product=<slug>
 * (app/(shop)/products/[id]/page.tsx pushes that URL,
 * and app/editor/page.tsx loads the product's editor
 * config from the parameter). Returns the slug when the
 * editor was opened with a product already chosen, and
 * null otherwise. Simple mode uses this to skip the
 * product picker for a pre-chosen product.
 */
export function entryProductSlug(params: URLSearchParams): string | null {
  const slug = params.get("product")
  return slug && slug.trim() ? slug : null
}

/** Left-sidebar sections hidden entirely in simple mode. */
export const SIMPLE_MODE_HIDDEN_SECTIONS: readonly string[] = ["tools", "brand", "layers"]

/** Right-sidebar tabs hidden entirely in simple mode. */
export const SIMPLE_MODE_HIDDEN_TABS: readonly string[] = ["price"]

export function sectionVisibleInSimpleMode(sectionId: string): boolean {
  return !SIMPLE_MODE_HIDDEN_SECTIONS.includes(sectionId)
}

export function tabVisibleInSimpleMode(tabId: string): boolean {
  return !SIMPLE_MODE_HIDDEN_TABS.includes(tabId)
}
