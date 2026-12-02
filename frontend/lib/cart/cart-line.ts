// Batch T104 (T103 finding F4) — the cart line's type label.
// The cart page rendered `item.productType.toUpperCase()`
// unguarded, so one line without a productType (a legacy or
// partially-imported line) crashed the WHOLE cart page to the
// error boundary. The line now stays visible with a plain
// fallback label instead — the problem is visible on the line
// itself, not hidden and not fatal to the rest of the cart.
// The Arabic fallback is a suggestion, not native-reviewed.

export function cartLineTypeLabel(
  productType: string | null | undefined,
  language: string,
): string {
  if (productType) return productType.toUpperCase()
  return language === "ar" ? "منتج مخصص ‡" : "Custom item"
}
