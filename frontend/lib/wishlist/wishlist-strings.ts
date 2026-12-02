// Wishlist card chrome (T132). The wishlist page's
// title, subtitle and toasts were already bilingual,
// but its cards rendered English-only chrome: the
// stock badge, the action buttons, the empty state,
// and a price printed in the prefix shape
// ("EGP 2.50") instead of the shared money form.
// Those strings live here now, one table, the same
// pattern as the catalogue and admin tables.
//
// Reused wording (attested elsewhere on this line):
// - addToCart: the catalogue strings' أضف إلى السلة
//   (lib/catalog/catalog-strings.ts, also the simple
//   flow's wording).
// - browseProducts: تصفح المنتجات, the cart and
//   orders empty states' wording.
// inStock, outOfStock, viewDetails, emptyTitle and
// emptyText were new suggestions; they were checked in
// the Dec 2, 2026 Arabic review pass.
//
// Product names, category tags and prices-as-data
// are NOT chrome and are not in this table. The
// price itself renders through the shared
// formatMoney (amount first, code after).

export type WishlistStringKey =
  | "addToCart"
  | "inStock"
  | "outOfStock"
  | "viewDetails"
  | "emptyTitle"
  | "emptyText"
  | "browseProducts"

export const WISHLIST_STRINGS: Record<WishlistStringKey, { en: string; ar: string }> = {
  addToCart: { en: "Add to Cart", ar: "أضف إلى السلة" },
  inStock: { en: "In Stock", ar: "متوفر" },
  outOfStock: { en: "Out of Stock", ar: "غير متوفر" },
  viewDetails: { en: "View Details", ar: "عرض التفاصيل" },
  emptyTitle: { en: "Your Wishlist is Empty", ar: "قائمة المفضلة فارغة" },
  emptyText: {
    en: "Start adding products to your wishlist to save them for later.",
    ar: "ابدأ بإضافة منتجات إلى قائمة المفضلة لحفظها لاحقًا.",
  },
  browseProducts: { en: "Browse Products", ar: "تصفح المنتجات" },
}

export function wishlistText(key: WishlistStringKey, language: string): string {
  const row = WISHLIST_STRINGS[key]
  return language === "ar" ? row.ar : row.en
}

export function wishlistStockLabel(inStock: boolean, language: string): string {
  return wishlistText(inStock ? "inStock" : "outOfStock", language)
}
