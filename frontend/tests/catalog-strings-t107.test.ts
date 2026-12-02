import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
  CATALOG_STRINGS,
  catalogText,
  discountRowLabel,
  materialRowLabel,
  minOrderLine,
  moqUnits,
  sizeRangeLine,
  totalPcsLabel,
} from "../lib/catalog/catalog-strings.ts"

// T107 — the catalogue pages' strings move into one table behind the
// existing language mechanism. The EN column must stay byte-identical
// to the literals the pages render today (pinned below, string for
// string); the AR column is a suggestion, not native-reviewed.

// The exact EN literals rendered by products/page.tsx and
// products/[id]/page.tsx before this batch.
const EXPECTED_EN: Record<string, string> = {
  heroBadge: "Unified catalogue · estimated pricing",
  heroTitle: "Custom Packaging for Your Brand",
  heroText: "Choose a product, configure material, printing and finishing options, and get prices estimated from our configured rate cards across quantity tiers. Products still under preparation are priced on request.",
  searchLabel: "Search packaging",
  searchPlaceholder: "Search",
  filterAll: "All",
  customisable: "Customisable",
  sortLabel: "Sort",
  sortPriceAsc: "Price: low to high",
  sortPriceDesc: "Price: high to low",
  sortName: "Name A–Z",
  loadingProducts: "Loading products…",
  loadError: "Could not load the product catalog.",
  tryAgain: "Try again",
  noMatches: "No products match your filters.",
  underPreparation: "Under preparation",
  priceFromSuffix: " from",
  estimatedFromRates: "Estimated from configured rates",
  dielineInPreparation: "Dieline in preparation",
  requestQuote: "Request quote",
  configure: "Configure",
  listFooter: "Packaging products include mailer boxes, shipping boxes, product boxes, mailing bags, carrier bags and label stickers with material and printing options.",
  productNotFound: "Product not found",
  productNotFoundText: "We couldn't find that product in the catalog.",
  backToProducts: "Back to products",
  statMoq: "MOQ",
  onRequest: "On request",
  statEstFrom: "Est. from / unit",
  statSizeUnit: "Size unit",
  shippingPerOrder: "Shipping calculated per order",
  madeToOrder: "Made to order",
  configurePrice: "Configure & price",
  estimatedPricingTitle: "Estimated pricing",
  estimatedPricingText: "Prices are estimated from our configured rate cards and are pending supplier confirmation.",
  dielineDeferredSuffix: " Dieline and prepress support for this product is still in preparation.",
  sizeLabel: "Size",
  sizeStandard: "Standard",
  sizeCustom: "Custom",
  dimLength: "length",
  dimWidth: "width",
  dimHeight: "height",
  quantityLabel: "Quantity",
  tiersPrefix: "Tiers:",
  tiersFallback: "based on quantity",
  quoteRequiredTitle: "This product is newly listed and still under preparation.",
  quoteRequiredText: "We don't have a verified price for it yet, so it can't be ordered online at an invented figure. Send us your size and quantity and we'll come back with a real quote.",
  requestAQuote: "Request a quote",
  calculating: "Calculating estimated price…",
  priceErrorFallback: "Could not price this configuration.",
  unitPrice: "Unit price",
  skuLabel: "SKU:",
  productionRow: "Production",
  optionsRow: "Print & finish options",
  marginRow: "Platform margin",
  vatRow: "VAT",
  shippingRow: "Shipping (estimated)",
  totalRow: "Total",
  addToCart: "Add to cart",
  designInEditor: "Design in the editor",
  toastAdded: "Added to cart",
  toastAddFailed: "Could not add to cart",
  toastLoginFallback: "Please log in and try again.",
}

test("T107: the EN column is byte-identical to today's rendered literals", () => {
  for (const [key, expected] of Object.entries(EXPECTED_EN)) {
    assert.equal((CATALOG_STRINGS as any)[key]?.en, expected, `EN drifted for ${key}`)
  }
  // And the table carries no key the pin does not know about.
  assert.deepEqual(Object.keys(CATALOG_STRINGS).sort(), Object.keys(EXPECTED_EN).sort())
})

test("T107: every key has an Arabic rendering (except the SKU code label)", () => {
  for (const [key, entry] of Object.entries(CATALOG_STRINGS) as [string, { en: string; ar: string }][]) {
    assert.ok(entry.ar.length > 0, `missing AR for ${key}`)
    if (key !== "skuLabel") assert.notEqual(entry.ar, entry.en, `AR left in English for ${key}`)
  }
  assert.equal(catalogText("heroTitle", "ar"), "تغليف مخصص لعلامتك التجارية")
  assert.equal(catalogText("heroTitle", "en"), "Custom Packaging for Your Brand")
  assert.equal(catalogText("heroTitle", "fr"), "Custom Packaging for Your Brand", "unknown languages fall back to EN")
})

test("T107: templated lines render exactly, both languages", () => {
  assert.equal(moqUnits(30, "en"), "MOQ 30 units")
  assert.equal(moqUnits(30, "ar"), "الحد الأدنى للطلب 30 وحدة")
  assert.equal(minOrderLine(30, 50, "en"), "Min order is 30 — quoting 50")
  assert.equal(minOrderLine(30, 50, "ar"), "الحد الأدنى للطلب 30 — سيتم تسعير 50")
  assert.equal(totalPcsLabel(30, "en"), "Total (30 pcs)")
  assert.equal(totalPcsLabel(30, "ar"), "الإجمالي (30 قطعة)")
  assert.equal(sizeRangeLine([10, 10, 5], [100, 100, null], "cm", "en"), "Min 10×10×5 — max 100×100×— cm")
  assert.equal(sizeRangeLine([10, 10, 5], [100, 100, null], "cm", "ar"), "الحد الأدنى 10×10×5 — الحد الأقصى 100×100×— cm")
  // An absent length/width renders empty, exactly as the JSX did before.
  assert.equal(sizeRangeLine([undefined, 10, null], [100, 100, 100], "cm", "en"), "Min ×10×— — max 100×100×100 cm")
  assert.equal(materialRowLabel("Kraft Cardboard", "en"), "Material · Kraft Cardboard")
  assert.equal(materialRowLabel("Kraft Cardboard", "ar"), "الخامة · Kraft Cardboard")
  assert.equal(discountRowLabel("−4%", "en"), "Quantity discount (−4%)")
  assert.equal(discountRowLabel("−4%", "ar"), "خصم الكمية (−4%)")
  assert.equal(discountRowLabel("", "en"), "Quantity discount ()")
})

test("T107: both pages render through the language mechanism, old literals gone", () => {
  const list = readFileSync(new URL("../app/(shop)/products/page.tsx", import.meta.url), "utf8")
  const detail = readFileSync(new URL("../app/(shop)/products/[id]/page.tsx", import.meta.url), "utf8")
  for (const [name, src] of [["list", list], ["detail", detail]] as const) {
    assert.match(src, /useLanguage\(\)/, `${name} page must read the site language`)
    assert.match(src, /catalogText\(/, `${name} page must render via the strings table`)
  }
  assert.doesNotMatch(list, /Custom Packaging for Your Brand/)
  assert.doesNotMatch(list, /No products match your filters\./)
  assert.doesNotMatch(list, /Unified catalogue · estimated pricing/)
  assert.doesNotMatch(detail, /Configure &amp; price|Configure & price/)
  assert.doesNotMatch(detail, /Back to products/)
  assert.doesNotMatch(detail, /Design in the editor/)
  assert.doesNotMatch(detail, /Calculating estimated price…/)
})
