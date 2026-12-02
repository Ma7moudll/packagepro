// Batch T31 — the simple editor flow (prototype).
//
// One guided path — product, size, material, artwork,
// summary — with minimal controls per step, behind
// NEXT_PUBLIC_SIMPLE_FLOW (default off; see
// simple-flow-flags.ts). This module is the flow's
// logic only: plain data and pure functions. The
// component lives in components/editor/simple/.
//
// Rules stated for the prototype:
// - Templates are managed by admins only. In this
//   prototype the template records below stand in for
//   what the admin catalogue (Phase 1a plan) would
//   serve; the flow can APPLY a template and exposes
//   no way to create, edit or delete one.
// - The material looks are prototype looks: flat
//   colours chosen so the three boards read as
//   visibly different in the preview. They are not
//   supplier colours and make no production claim.
// - No prices are invented. The summary shows a price
//   only when approved price data is supplied to
//   priceFor; the editor catalogue carries none, so
//   in practice it shows "quote on request".
// - Every label exists in English and Arabic; the
//   component renders dir from the language and uses
//   logical (inline) layout properties only.

import type { ModelDimensions } from "./state/types"
// The quote mapper (simple-flow-quote.ts) imports FLOW_MATERIALS and
// FlowState from this module; this module uses its resolver for MOQ
// defaults. Both sides call each other only at run time.
import { resolveFlowProduct } from "./simple-flow-quote.ts"

export type FlowStepId = "product" | "size" | "material" | "artwork" | "summary"

export interface BilingualLabel {
  en: string
  ar: string
}

export const FLOW_STEPS: { id: FlowStepId; label: BilingualLabel }[] = [
  { id: "product", label: { en: "Product", ar: "المنتج" } },
  { id: "size", label: { en: "Size", ar: "المقاس" } },
  { id: "material", label: { en: "Material", ar: "الخامة" } },
  { id: "artwork", label: { en: "Artwork", ar: "التصميم" } },
  { id: "summary", label: { en: "Summary", ar: "الملخص" } },
]

export const FLOW_LABELS: Record<string, BilingualLabel> = {
  title: { en: "Design your packaging", ar: "صمّم تغليفك" },
  back: { en: "Back", ar: "رجوع" },
  next: { en: "Next", ar: "التالي" },
  chooseProduct: { en: "Choose a product", ar: "اختر منتجًا" },
  // Batch T194m — "Change product" chooser labels. The
  // Arabic strings are SUGGESTIONS for review, written
  // for this batch; they are not settled copy.
  changeProduct: { en: "Change product", ar: "تغيير المنتج" },
  currentProduct: { en: "Current product", ar: "المنتج الحالي" },
  switchResetIntro: { en: "Switching product reset:", ar: "أدى تبديل المنتج إلى إعادة تعيين:" },
  switchResetDimensions: {
    en: "dimensions were reset to the new product's defaults",
    ar: "أُعيد تعيين الأبعاد إلى القيم الافتراضية للمنتج الجديد",
  },
  switchResetMaterial: {
    en: "material was reset to the new product's default",
    ar: "أُعيد تعيين الخامة إلى القيمة الافتراضية للمنتج الجديد",
  },
  switchResetArtwork: { en: "artwork was cleared", ar: "مُسح التصميم" },
  dismiss: { en: "Dismiss", ar: "إغلاق" },
  applyTemplate: { en: "Start from a template", ar: "ابدأ من قالب" },
  noTemplate: { en: "No template", ar: "بدون قالب" },
  length: { en: "Length (mm)", ar: "الطول (ملم)" },
  width: { en: "Width (mm)", ar: "العرض (ملم)" },
  height: { en: "Height (mm)", ar: "الارتفاع (ملم)" },
  chooseMaterial: { en: "Choose a material", ar: "اختر الخامة" },
  prototypeLook: { en: "Prototype look", ar: "مظهر تجريبي" },
  materialsNote: {
    en: "Prototype looks only. The imported / Egyptian white distinction is a prototype label, not a catalogue fact.",
    ar: "أشكال تجريبية فقط. التمييز بين الأبيض المستورد والأبيض المصري تسمية تجريبية، وليس حقيقة في الكتالوج.",
  },
  printSide: { en: "Print", ar: "الطباعة" },
  printOutside: { en: "Outside only", ar: "من الخارج فقط" },
  printBoth: { en: "Outside and inside", ar: "من الخارج والداخل" },
  artworkNote: { en: "Note for your artwork (optional)", ar: "ملحوظة لتصميمك (اختياري)" },
  summaryProduct: { en: "Product", ar: "المنتج" },
  summarySize: { en: "Size", ar: "المقاس" },
  summaryMaterial: { en: "Material", ar: "الخامة" },
  summaryPrint: { en: "Print", ar: "الطباعة" },
  summaryTemplate: { en: "Template", ar: "القالب" },
  summaryPrice: { en: "Price", ar: "السعر" },
  quantity: { en: "Quantity", ar: "الكمية" },
  summaryQuantity: { en: "Quantity", ar: "الكمية" },
  addToCart: { en: "Add to cart", ar: "أضف إلى السلة" },
  addingToCart: { en: "Adding…", ar: "جارٍ الإضافة…" },
  addToCartError: {
    en: "Could not add to cart — try again.",
    ar: "تعذّرت الإضافة إلى السلة — حاول مرة أخرى.",
  },
  priceLoading: { en: "Calculating price…", ar: "جارٍ حساب السعر…" },
  priceUnavailable: { en: "Price unavailable — try again.", ar: "السعر غير متاح — حاول مرة أخرى." },
  priceRetry: { en: "Retry", ar: "إعادة المحاولة" },
  unitPrice: { en: "Unit price", ar: "سعر الوحدة" },
  totalForQuantity: { en: "Total", ar: "الإجمالي" },
  subtotalLabel: { en: "Subtotal", ar: "المجموع الفرعي" },
  taxLabel: { en: "Tax", ar: "الضريبة" },
  shippingEstimate: { en: "Shipping (estimate)", ar: "الشحن (تقديري)" },
  sizeOutOfRange: {
    en: "This size is outside the priced range for this product.",
    ar: "هذا المقاس خارج نطاق التسعير لهذا المنتج.",
  },
  quantityInvalid: {
    en: "Enter a whole-number quantity of at least 1.",
    ar: "أدخل كمية بعدد صحيح لا يقل عن 1.",
  },
  quoteOnRequest: { en: "Quote on request", ar: "السعر عند الطلب" },
  preview: { en: "Preview", ar: "معاينة" },
  previewNote: {
    en: "Preview note: this prototype draws the library dieline directly, whatever the editor's routing flag says, and it ignores board thickness.",
    ar: "ملحوظة المعاينة: هذا النموذج يرسم خط القطع من المكتبة مباشرة، بغض النظر عن إعداد التوجيه في المحرر، ويتجاهل سماكة اللوح.",
  },
  sizeWarning: {
    en: "Size must be between 25 and 1200 mm in every dimension. Nothing is resized for you — fix the size to continue.",
    ar: "يجب أن يكون المقاس بين 25 و1200 ملم في كل بُعد. لن يتم تغيير المقاس نيابة عنك — صحّح المقاس للمتابعة.",
  },
}

export interface FlowMaterial {
  code: string
  // The real editor material code this prototype
  // look maps to (products-data availableMaterials).
  // The flow codes are look ids, not catalogue
  // materials: in particular the catalogue has no
  // origin fact for white board, so the imported /
  // Egyptian white distinction below is a prototype
  // label, not a catalogue fact. The 3D canvas
  // treats the Egyptian-white look as
  // corrugated-white (DesignCanvas3D), which is the
  // mapping used here.
  editorCode: string
  label: BilingualLabel
  // Prototype look: base fills the panels, flap the
  // flap faces, so the board reads in the preview.
  look: { base: string; flap: string }
  prototype: true
}

export const FLOW_MATERIALS: FlowMaterial[] = [
  {
    code: "cardboard-kraft",
    editorCode: "cardboard-kraft",
    label: { en: "Kraft brown", ar: "كرافت بني" },
    look: { base: "#c49a68", flap: "#ac814f" },
    prototype: true,
  },
  {
    code: "cardboard-white",
    editorCode: "cardboard-white",
    label: { en: "White (imported)", ar: "أبيض (مستورد)" },
    look: { base: "#f7f7f4", flap: "#e9e9e5" },
    prototype: true,
  },
  {
    code: "egyptian-white",
    editorCode: "corrugated-white",
    label: { en: "White (Egyptian)", ar: "أبيض (مصري)" },
    look: { base: "#f0e4c8", flap: "#e2d0a4" },
    prototype: true,
  },
]

// Template records. Admin-managed data, read-only in
// the flow: dimensions are the catalogue's own
// default dimensions for each product (pinned by
// test against products-data.ts).
export interface FlowTemplate {
  id: string
  label: BilingualLabel
  productId: string
  dimensions: ModelDimensions
  materialCode: string
}

export const FLOW_TEMPLATES: FlowTemplate[] = [
  {
    id: "starter-mailer",
    label: { en: "Starter mailer box", ar: "صندوق بريدي أساسي" },
    productId: "mailer_box",
    dimensions: { length: 265, width: 195, height: 60 },
    materialCode: "cardboard-kraft",
  },
  {
    id: "product-carton",
    label: { en: "Product carton", ar: "علبة منتج" },
    productId: "folding_carton",
    dimensions: { length: 150, width: 100, height: 200 },
    materialCode: "cardboard-white",
  },
  {
    id: "paper-bag",
    label: { en: "Paper bag", ar: "كيس ورقي" },
    productId: "paper_bag",
    dimensions: { length: 250, width: 100, height: 300 },
    materialCode: "egyptian-white",
  },
]

export interface FlowState {
  productId: string
  quantity: number
  dimensions: ModelDimensions
  materialCode: string
  printSide: "outside" | "both"
  artworkNote: string
  templateId?: string
}

// The flow's size rule, matching the library's own
// range (lib/dieline-gen validateSpec): every
// dimension must be a finite number between 25 and
// 1200 mm. A cleared field parses to NaN and fails
// here like any other bad value — it is never
// coerced to 0 and never silently replaced.
export const FLOW_SIZE_MIN_MM = 25
export const FLOW_SIZE_MAX_MM = 1200

export function validateFlowSize(dimensions: ModelDimensions): BilingualLabel | null {
  const bad = [dimensions.length, dimensions.width, dimensions.height].some(
    (v) => !Number.isFinite(v) || v < FLOW_SIZE_MIN_MM || v > FLOW_SIZE_MAX_MM,
  )
  return bad ? FLOW_LABELS.sizeWarning : null
}

export function createFlowState(product: { id: string; defaultDimensions: ModelDimensions }): FlowState {
  return {
    productId: product.id,
    quantity: resolveFlowProduct(product.id)?.moq ?? 1,
    dimensions: { ...product.defaultDimensions },
    materialCode: FLOW_MATERIALS[0].code,
    printSide: "outside",
    artworkNote: "",
  }
}

export function selectProduct(
  state: FlowState,
  product: { id: string; defaultDimensions: ModelDimensions },
): FlowState {
  return {
    ...state,
    productId: product.id,
    quantity: resolveFlowProduct(product.id)?.moq ?? 1,
    dimensions: { ...product.defaultDimensions },
    templateId: undefined,
  }
}

export function setDimension(state: FlowState, key: keyof ModelDimensions, value: number): FlowState {
  return { ...state, dimensions: { ...state.dimensions, [key]: value }, templateId: state.templateId }
}

// Quantities are whole units everywhere downstream (the quote and
// cart schemas both require an integer), so a fractional entry is
// rounded here; a cleared or non-numeric field is stored as NaN and
// warned about — never coerced to 0 and never silently replaced,
// the same rule the size fields follow. Nothing clamps the value:
// below the product's MOQ it is stored as given and validateFlow-
// Quantity names the MOQ; the server remains the authority that
// rejects it (pricing.service quoteCatalog).
export function setQuantity(state: FlowState, value: number): FlowState {
  return { ...state, quantity: Number.isFinite(value) ? Math.round(value) : value }
}

export function validateFlowQuantity(state: FlowState): BilingualLabel | null {
  if (!Number.isFinite(state.quantity) || state.quantity < 1) return FLOW_LABELS.quantityInvalid
  const moq = resolveFlowProduct(state.productId)?.moq
  if (moq !== undefined && state.quantity < moq) {
    return {
      en: `Minimum order for this product is ${moq}.`,
      ar: `الحد الأدنى لطلب هذا المنتج هو ${moq}.`,
    }
  }
  return null
}

export function selectMaterial(state: FlowState, materialCode: string): FlowState {
  return { ...state, materialCode }
}

export function applyTemplate(state: FlowState, templateId: string): FlowState {
  const template = FLOW_TEMPLATES.find((t) => t.id === templateId)
  if (!template) return state
  return {
    ...state,
    productId: template.productId,
    quantity: resolveFlowProduct(template.productId)?.moq ?? 1,
    dimensions: { ...template.dimensions },
    materialCode: template.materialCode,
    templateId: template.id,
  }
}

// A price exists only when approved price data is
// supplied. The editor catalogue supplies none, so
// this returns null for every real product today.
export function priceFor(product: { priceFrom?: number } | undefined): number | null {
  return typeof product?.priceFrom === "number" ? product.priceFrom : null
}

export function summaryPriceLabel(product: { priceFrom?: number } | undefined): BilingualLabel {
  const price = priceFor(product)
  if (price === null) return FLOW_LABELS.quoteOnRequest
  return { en: `EGP ${price}`, ar: `${price} جنيه` }
}
