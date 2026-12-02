/**
 * T117: Arabic labels for the editor's Product Type chips.
 *
 * The shared catalogue categories (shared/catalog/products)
 * carry an English name only, and the editor sidebar printed
 * it raw — so the chips stayed English in Arabic. The labels
 * live here, on the frontend side, in the pattern of T107's
 * catalogue strings: the English column is the shared name
 * byte-for-byte, and each Arabic label is either drawn from
 * wording the project already uses (noted per entry) or a
 * suggestion marked ‡ in the T117 report — not
 * native-reviewed. Unknown slugs fall back to the shared
 * name, so a future category degrades to today's behaviour
 * instead of breaking.
 */
export const CATALOGUE_CATEGORY_LABELS: Record<string, { en: string; ar: string }> = {
  all: { en: "All", ar: "الكل" }, // الكل: the project's own "all" label (template categories, order chips)
  boxes: { en: "Boxes", ar: "صناديق" }, // صناديق: template categories
  bags: { en: "Bags", ar: "حقائب" }, // حقائب: template categories
  "labels-stickers": { en: "Labels & Stickers", ar: "ملصقات واستيكرات" }, // ملصقات attested; the combined label was a suggestion, settled in the Dec 2 Arabic review
  pouches: { en: "Pouches", ar: "أكياس" }, // أكياس: catalogue wording (أكياس الإرسال / أكياس الحمل)
  "cups-tubes": { en: "Cups & Tubes", ar: "أكواب وأنابيب" }, // أنابيب attested (template categories); the combined label is a suggestion
  envelopes: { en: "Envelopes", ar: "أظرف" }, // plural of ظرف, the envelope products' own word
  "paper-tape": { en: "Paper & Tape", ar: "ورق وشريط لاصق" }, // ورق attested; the combined label is a suggestion
  cards: { en: "Cards", ar: "بطاقات" }, // بطاقات: the card products' own word (بطاقات عمل / بطاقات ولاء)
  accessories: { en: "Accessories", ar: "إكسسوارات" }, // suggestion
}

export function catalogueCategoryLabel(slug: string, language: string, fallbackName: string): string {
  const labels = CATALOGUE_CATEGORY_LABELS[slug]
  if (!labels) return fallbackName
  return language === "ar" ? labels.ar : labels.en
}
