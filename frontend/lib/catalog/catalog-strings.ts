/**
 * T107: the catalogue pages' strings (products list + product
 * detail), in one table, rendered through the site's existing
 * language mechanism (useLanguage), following the T86 footer
 * pattern. The EN column is byte-identical to the literals the
 * pages rendered before this batch — pinned by
 * tests/catalog-strings-t107.test.ts.
 *
 * The Arabic column was reviewed in the Dec 2, 2026 Arabic
 * pass (user-requested): every line checked, language errors
 * and odd translations fixed in place.
 *
 * NOT in this table (catalogue DATA, not code — translating it
 * is data work, flagged in the T107 report): product names and
 * descriptions, category and subcategory names, preset size
 * names, option group labels and their value labels, and the
 * quoted material's name. Those arrive from the catalogue API
 * and render as provided in both languages.
 */
export const CATALOG_STRINGS = {
  // Products list — hero
  heroBadge: { en: "Unified catalogue · estimated pricing", ar: "كتالوج موحّد · أسعار تقديرية" },
  heroTitle: { en: "Custom Packaging for Your Brand", ar: "تغليف مخصص لعلامتك التجارية" },
  heroText: {
    en: "Choose a product, configure material, printing and finishing options, and get prices estimated from our configured rate cards across quantity tiers. Products still under preparation are priced on request.",
    ar: "اختر منتجًا وحدّد الخامة والطباعة والتشطيب، واحصل على أسعار تقديرية من بطاقات الأسعار المعتمدة لدينا عبر شرائح الكميات. المنتجات التي ما تزال قيد التجهيز تُسعَّر عند الطلب.",
  },
  // Products list — filters
  searchLabel: { en: "Search packaging", ar: "ابحث في التغليف" },
  searchPlaceholder: { en: "Search", ar: "بحث" },
  filterAll: { en: "All", ar: "الكل" },
  customisable: { en: "Customisable", ar: "قابل للتخصيص" },
  sortLabel: { en: "Sort", ar: "الترتيب" },
  sortPriceAsc: { en: "Price: low to high", ar: "السعر: من الأقل إلى الأعلى" },
  sortPriceDesc: { en: "Price: high to low", ar: "السعر: من الأعلى إلى الأقل" },
  sortName: { en: "Name A–Z", ar: "الاسم أ–ي" },
  // Products list — states
  loadingProducts: { en: "Loading products…", ar: "جارٍ تحميل المنتجات…" },
  loadError: { en: "Could not load the product catalog.", ar: "تعذّر تحميل كتالوج المنتجات." },
  tryAgain: { en: "Try again", ar: "حاول مرة أخرى" },
  noMatches: { en: "No products match your filters.", ar: "لا توجد منتجات مطابقة للفلاتر." },
  // Products list — card
  underPreparation: { en: "Under preparation", ar: "قيد التجهيز" },
  priceFromSuffix: { en: " from", ar: " فأكثر" },
  estimatedFromRates: { en: "Estimated from configured rates", ar: "تقديري من الأسعار المعتمدة" },
  dielineInPreparation: { en: "Dieline in preparation", ar: "قالب القص قيد التجهيز" },
  requestQuote: { en: "Request quote", ar: "اطلب عرض سعر" },
  configure: { en: "Configure", ar: "خصّص" },
  listFooter: {
    en: "Packaging products include mailer boxes, shipping boxes, product boxes, mailing bags, carrier bags and label stickers with material and printing options.",
    ar: "تشمل منتجات التغليف العلب البريدية وعلب الشحن وعلب المنتجات والأكياس البريدية وأكياس الحمل والملصقات اللاصقة، مع خيارات الخامات والطباعة.",
  },
  // Product detail — not found / navigation
  productNotFound: { en: "Product not found", ar: "المنتج غير موجود" },
  productNotFoundText: { en: "We couldn't find that product in the catalog.", ar: "لم نتمكن من العثور على هذا المنتج في الكتالوج." },
  backToProducts: { en: "Back to products", ar: "عودة إلى المنتجات" },
  // Product detail — stat tiles and badges
  statMoq: { en: "MOQ", ar: "الحد الأدنى للطلب" },
  onRequest: { en: "On request", ar: "عند الطلب" },
  statEstFrom: { en: "Est. from / unit", ar: "السعر التقديري / للوحدة" },
  statSizeUnit: { en: "Size unit", ar: "وحدة القياس" },
  shippingPerOrder: { en: "Shipping calculated per order", ar: "الشحن يُحسب لكل طلب" },
  madeToOrder: { en: "Made to order", ar: "يُصنع عند الطلب" },
  // Product detail — configure panel
  configurePrice: { en: "Configure & price", ar: "التخصيص والسعر" },
  estimatedPricingTitle: { en: "Estimated pricing", ar: "أسعار تقديرية" },
  estimatedPricingText: {
    en: "Prices are estimated from our configured rate cards and are pending supplier confirmation.",
    ar: "الأسعار تقديرية من بطاقات الأسعار المعتمدة لدينا وبانتظار تأكيد المورّد.",
  },
  dielineDeferredSuffix: {
    en: " Dieline and prepress support for this product is still in preparation.",
    ar: " دعم قالب القص والتجهيز للطباعة لهذا المنتج ما يزال قيد الإعداد.",
  },
  sizeLabel: { en: "Size", ar: "المقاس" },
  sizeStandard: { en: "Standard", ar: "قياسي" },
  sizeCustom: { en: "Custom", ar: "مخصص" },
  dimLength: { en: "length", ar: "الطول" },
  dimWidth: { en: "width", ar: "العرض" },
  dimHeight: { en: "height", ar: "الارتفاع" },
  quantityLabel: { en: "Quantity", ar: "الكمية" },
  tiersPrefix: { en: "Tiers:", ar: "الشرائح:" },
  tiersFallback: { en: "based on quantity", ar: "حسب الكمية" },
  // Product detail — quote-required block
  quoteRequiredTitle: {
    en: "This product is newly listed and still under preparation.",
    ar: "هذا المنتج مُدرج حديثًا وما يزال قيد التجهيز.",
  },
  quoteRequiredText: {
    en: "We don't have a verified price for it yet, so it can't be ordered online at an invented figure. Send us your size and quantity and we'll come back with a real quote.",
    ar: "ليس لدينا سعر موثّق له بعد، لذلك لا يمكن طلبه عبر الإنترنت برقم مختلق. أرسل إلينا المقاس والكمية وسنعود إليك بعرض سعر حقيقي.",
  },
  requestAQuote: { en: "Request a quote", ar: "اطلب عرض سعر" },
  // Product detail — quote panel
  calculating: { en: "Calculating estimated price…", ar: "جارٍ حساب السعر التقديري…" },
  priceErrorFallback: { en: "Could not price this configuration.", ar: "تعذّر تسعير هذه المواصفات." },
  unitPrice: { en: "Unit price", ar: "سعر الوحدة" },
  skuLabel: { en: "SKU:", ar: "SKU:" },
  productionRow: { en: "Production", ar: "الإنتاج" },
  optionsRow: { en: "Print & finish options", ar: "خيارات الطباعة والتشطيب" },
  marginRow: { en: "Platform margin", ar: "هامش المنصة" },
  vatRow: { en: "VAT", ar: "ضريبة القيمة المضافة" },
  shippingRow: { en: "Shipping (estimated)", ar: "الشحن (تقديري)" },
  totalRow: { en: "Total", ar: "الإجمالي" },
  addToCart: { en: "Add to cart", ar: "أضف إلى السلة" },
  designInEditor: { en: "Design in the editor", ar: "صمّم في المحرر" },
  // Product detail — toasts
  toastAdded: { en: "Added to cart", ar: "أُضيف إلى السلة" },
  toastAddFailed: { en: "Could not add to cart", ar: "تعذّرت الإضافة إلى السلة" },
  toastLoginFallback: { en: "Please log in and try again.", ar: "سجّل الدخول وحاول مرة أخرى." },
} as const

export type CatalogStringKey = keyof typeof CATALOG_STRINGS

export function catalogText(key: CatalogStringKey, language: string): string {
  const entry = CATALOG_STRINGS[key]
  return language === "ar" ? entry.ar : entry.en
}

/** List card line: "MOQ 30 units". */
export function moqUnits(moq: number, language: string): string {
  return language === "ar" ? `الحد الأدنى للطلب ${moq} وحدة` : `MOQ ${moq} units`
}

/** Quantity note when the entered quantity is below the MOQ. */
export function minOrderLine(moq: number, effectiveQty: number, language: string): string {
  return language === "ar"
    ? `الحد الأدنى للطلب ${moq} — سيتم تسعير ${effectiveQty}`
    : `Min order is ${moq} — quoting ${effectiveQty}`
}

/** Quote box line: "Total (30 pcs)". */
export function totalPcsLabel(quantity: number, language: string): string {
  return language === "ar" ? `الإجمالي (${quantity} قطعة)` : `Total (${quantity} pcs)`
}

/** Custom-size range note; only the height renders "—" when empty, as today. */
export function sizeRangeLine(
  min: [number | undefined, number | undefined, number | null | undefined],
  max: [number | undefined, number | undefined, number | null | undefined],
  unit: string,
  language: string,
): string {
  const f = (v: number | null | undefined) => (v ? String(v) : "—")
  const g = (v: number | undefined) => (v == null ? "" : String(v))
  const minText = `${g(min[0])}×${g(min[1])}×${f(min[2])}`
  const maxText = `${g(max[0])}×${g(max[1])}×${f(max[2])}`
  return language === "ar"
    ? `الحد الأدنى ${minText} — الحد الأقصى ${maxText} ${unit}`
    : `Min ${minText} — max ${maxText} ${unit}`
}

/** Breakdown row: "Material · <name from the quote (data)>". */
export function materialRowLabel(materialName: string, language: string): string {
  return language === "ar" ? `الخامة · ${materialName}` : `Material · ${materialName}`
}

/** Breakdown row: "Quantity discount (<already-formatted percent>)". */
export function discountRowLabel(percentText: string, language: string): string {
  return language === "ar" ? `خصم الكمية (${percentText})` : `Quantity discount (${percentText})`
}
