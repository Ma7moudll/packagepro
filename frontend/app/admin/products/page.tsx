"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useAuth } from "@/providers/auth-provider"
import { useLanguage } from "@/providers/language-provider"
import {
  adminProductsApi,
  type AdminProduct,
  type AdminProductCreateInput,
  type AdminProductDimensions,
  type AdminProductStatus,
  type AdminProductUpdateInput,
  type AdminSubcategoryOption,
  type RateCard,
} from "@/lib/api/admin"
import { ApiClientError } from "@/lib/api/client"

// Brand tokens (PackagePro identity): Deep Navy / Package Green /
// dark green / Soft Mint / Kraft-neutral border.
const NAVY = "#142D3B"
const GREEN = "#087F68"
const DARK_GREEN = "#055E4D"
const MINT = "#DDF1E9"
const BORDER = "#D6D0C2"
const RED = "#B42318"

const STR = {
  en: {
    title: "Products & Rate Cards",
    subtitle:
      "Create and edit products here, including drafts. Publish only validated products. A numeric price requires an approved exact-match Rate Card; otherwise the customer sees Price on request.",
    loading: "Loading…",
    refresh: "Refresh",
    forbidden: "403 — This page is for ADMIN accounts only. Your account does not have access.",
    products: "Products",
    noProducts: "No products yet. Create the first product with the form below.",
    newProduct: "New product",
    edit: "Edit",
    status: "Status",
    statusDraft: "Draft",
    statusReady: "Ready for review",
    statusPublished: "Published",
    statusArchived: "Archived",
    preview: "catalog preview",
    previewOnly: "Preview only — visible, cannot be configured or bought",
    available: "Available — can be configured and bought",
    hidden: "Hidden from customers",
    moq: "MOQ",
    priceFrom: "Price from",
    priceOnRequest: "Price on request",
    publish: "Publish",
    unpublish: "Unpublish",
    publishedOk: "Published.",
    unpublishedOk: "Unpublished (back to draft).",
    archivedHint: "Archived — edit and move it back to draft before publishing.",
    warnings: "Warnings",
    category: "Category",
    dimensions: "Dimensions",
    quoteCheck: "Quote check",
    quantity: "Quantity",
    check: "Check quote",
    quoteRequired: "QUOTE_REQUIRED — Price on request (no approved exact-match Rate Card).",
    quotePriced: "Priced",
    unit: "unit",
    total: "total",
    // Product form
    createProduct: "Create product",
    editProduct: "Edit product",
    name: "Name",
    slug: "Slug (URL)",
    slugHint: "Lowercase letters, numbers and hyphens. Must be unique; changing it changes the product URL.",
    subcategory: "Subcategory",
    selectSubcategory: "Select a subcategory…",
    subcategoryIdManual: "Subcategory ID",
    subcategoryManualHint:
      "No subcategory options could be loaded from the catalog, so enter the subcategory ID directly.",
    subcategoryOptionsWarning:
      "Subcategory options could not be loaded from the catalog; options below come from existing products only.",
    customisation: "Customisation",
    customisationCustom: "Custom",
    customisationPlain: "Plain",
    customisationPrePrinted: "Pre-printed",
    productType: "Product type",
    boxType: "Box type (optional)",
    boxTypeHint: "e.g. mailer-box, folding-carton, rigid-box, paper-bag",
    sizeUnit: "Size unit",
    shortDescription: "Short description (optional)",
    description: "Description (optional)",
    thumbnail: "Thumbnail URL (optional)",
    catalogPreview: "Show in catalog as preview",
    catalogPreviewHint:
      "Preview-only visibility: customers can see it but cannot configure, price or buy it until it is published.",
    statusTransition: "Status",
    statusHint:
      "Status is the only commercial gate. Publishing runs the publish validation; only transitions allowed from the current status are offered.",
    minDimensions: "Minimum dimensions (optional)",
    maxDimensions: "Maximum dimensions (optional)",
    length: "Length",
    width: "Width",
    height: "Height",
    dimensionsHint:
      "Fill all three values or leave the group empty. A custom product needs both groups before it can be published.",
    saveCreate: "Create product",
    saveEdit: "Save changes",
    cancel: "Cancel",
    createdOk: "Product created.",
    updatedOk: "Product saved.",
    noChanges: "No changes to save.",
    errName: "Name is required.",
    errSlug: "Slug is required and must use lowercase letters, numbers and hyphens only.",
    errSubcategory: "Select a subcategory.",
    errMoq: "MOQ must be a whole number of at least 1.",
    errBoxType: "Box type must use lowercase letters, numbers and hyphens only.",
    errThumbnail: "Thumbnail must be an http(s) URL or a path starting with /.",
    errDimensions:
      "Dimensions must be positive numbers, each group fully filled or fully empty, and minimum must not exceed maximum.",
    errDimensionsPublish:
      "A custom product needs minimum and maximum dimensions before it can be published.",
    // Rate Cards
    createCard: "Create Rate Card",
    product: "Product",
    selectProduct: "Select a product…",
    material: "Material code",
    materialPh: "e.g. white",
    unitPrice: "Unit price (EGP)",
    minQty: "Min quantity (optional)",
    maxQty: "Max quantity (optional)",
    variantId: "Variant ID (optional)",
    sizeCode: "Size code (optional)",
    create: "Create draft card",
    createdCardOk: "Rate Card created as draft. Submit it for approval when ready.",
    errProduct: "Select a product.",
    errMaterial: "Material code is required.",
    errUnitPrice: "Unit price must be a positive number.",
    errRange: "Min/max quantity must be positive whole numbers, and min must not exceed max.",
    cards: "Rate Cards",
    noCards: "No Rate Cards yet.",
    range: "Quantity range",
    openEnded: "open",
    variant: "Variant",
    size: "Size",
    createdBy: "Created by",
    approvedBy: "Approved by",
    rejectedBy: "Rejected by",
    rejectReason: "Reject reason",
    submit: "Submit for approval",
    resubmit: "Resubmit for approval",
    approve: "Approve",
    reject: "Reject",
    withdraw: "Withdraw",
    withdrawnOk: "Rate Card withdrawn.",
    rejectPh: "Reason (required)",
    errRejectReason: "A reason is required to reject.",
    creatorCannotApprove: "You created this card, so you cannot approve it — another admin must approve.",
    approvedImmutable: "Approved cards are immutable and cannot be resubmitted. Create a new card to change the price.",
    archivedNote: "Archived card — no actions available.",
    submittedOk: "Submitted for approval.",
    approvedOk: "Rate Card approved.",
    rejectedOk: "Rate Card rejected.",
    you: "(you)",
  },
  ar: {
    title: "المنتجات وبطاقات الأسعار",
    subtitle:
      "أنشئ وعدّل المنتجات من هنا، بما فيها المسودات. انشر المنتجات المتحقق منها فقط. السعر الرقمي يحتاج بطاقة سعر معتمدة ومطابقة تمامًا؛ غير كده العميل هيشوف «السعر عند الطلب».",
    loading: "جاري التحميل…",
    refresh: "تحديث",
    forbidden: "403 — الصفحة دي لحسابات ADMIN بس. حسابك مالوش صلاحية.",
    products: "المنتجات",
    noProducts: "لسه مفيش منتجات. أنشئ أول منتج من النموذج اللي تحت.",
    newProduct: "منتج جديد",
    edit: "تعديل",
    status: "الحالة",
    statusDraft: "مسودة",
    statusReady: "جاهز للمراجعة",
    statusPublished: "منشور",
    statusArchived: "مؤرشف",
    preview: "معاينة في الكتالوج",
    previewOnly: "معاينة فقط — ظاهر للعميل لكن مينفعش يتظبط أو يتشري",
    available: "متاح — ينفع يتظبط ويتشري",
    hidden: "مخفي عن العملاء",
    moq: "الحد الأدنى للطلب",
    priceFrom: "السعر يبدأ من",
    priceOnRequest: "السعر عند الطلب",
    publish: "نشر",
    unpublish: "إلغاء النشر",
    publishedOk: "تم النشر.",
    unpublishedOk: "تم إلغاء النشر (رجع مسودة).",
    archivedHint: "مؤرشف — عدّله ورجّعه مسودة قبل النشر.",
    warnings: "تحذيرات",
    category: "التصنيف",
    dimensions: "المقاسات",
    quoteCheck: "فحص عرض السعر",
    quantity: "الكمية",
    check: "افحص السعر",
    quoteRequired: "QUOTE_REQUIRED — السعر عند الطلب (مفيش بطاقة سعر معتمدة ومطابقة تمامًا).",
    quotePriced: "له سعر",
    unit: "للوحدة",
    total: "الإجمالي",
    createProduct: "إنشاء منتج",
    editProduct: "تعديل منتج",
    name: "الاسم",
    slug: "الـ Slug (رابط المنتج)",
    slugHint: "حروف إنجليزية صغيرة وأرقام وشرطات بس. لازم يكون فريد؛ تغييره بيغيّر رابط المنتج.",
    subcategory: "التصنيف الفرعي",
    selectSubcategory: "اختر تصنيف فرعي…",
    subcategoryIdManual: "معرّف التصنيف الفرعي",
    subcategoryManualHint:
      "مقدرناش نحمّل اختيارات التصنيفات الفرعية من الكتالوج، فاكتب معرّف التصنيف الفرعي مباشرة.",
    subcategoryOptionsWarning:
      "مقدرناش نحمّل اختيارات التصنيفات الفرعية من الكتالوج؛ الاختيارات اللي تحت جاية من المنتجات الموجودة بس.",
    customisation: "التخصيص",
    customisationCustom: "مخصص",
    customisationPlain: "سادة",
    customisationPrePrinted: "مطبوع جاهز",
    productType: "نوع المنتج",
    boxType: "نوع العلبة (اختياري)",
    boxTypeHint: "مثال: mailer-box, folding-carton, rigid-box, paper-bag",
    sizeUnit: "وحدة المقاس",
    shortDescription: "وصف قصير (اختياري)",
    description: "الوصف (اختياري)",
    thumbnail: "رابط الصورة المصغرة (اختياري)",
    catalogPreview: "إظهار في الكتالوج كمعاينة",
    catalogPreviewHint:
      "ظهور للمعاينة بس: العميل يشوفه لكن مينفعش يظبطه أو يسعّره أو يشتريه لحد ما يتنشر.",
    statusTransition: "الحالة",
    statusHint:
      "الحالة هي البوابة التجارية الوحيدة. النشر بيعدي على تحقق النشر؛ والاختيارات المعروضة هي الانتقالات المسموحة من الحالة الحالية بس.",
    minDimensions: "أقل مقاسات (اختياري)",
    maxDimensions: "أعلى مقاسات (اختياري)",
    length: "الطول",
    width: "العرض",
    height: "الارتفاع",
    dimensionsHint:
      "املى القيم التلاتة أو سيب المجموعة فاضية. المنتج المخصص محتاج المجموعتين قبل ما يتنشر.",
    saveCreate: "إنشاء المنتج",
    saveEdit: "حفظ التغييرات",
    cancel: "إلغاء",
    createdOk: "تم إنشاء المنتج.",
    updatedOk: "تم حفظ المنتج.",
    noChanges: "مفيش تغييرات تتحفظ.",
    errName: "الاسم مطلوب.",
    errSlug: "الـ Slug مطلوب ولازم يكون حروف إنجليزية صغيرة وأرقام وشرطات بس.",
    errSubcategory: "اختر تصنيف فرعي.",
    errMoq: "الحد الأدنى للطلب لازم يكون رقم صحيح 1 على الأقل.",
    errBoxType: "نوع العلبة لازم يكون حروف إنجليزية صغيرة وأرقام وشرطات بس.",
    errThumbnail: "الصورة المصغرة لازم تكون رابط http(s) أو مسار بيبدأ بـ /.",
    errDimensions:
      "المقاسات لازم تكون أرقام موجبة، وكل مجموعة تتملى كلها أو تتساب فاضية، والأقل ميزيدش عن الأعلى.",
    errDimensionsPublish:
      "المنتج المخصص محتاج أقل وأعلى مقاسات قبل ما يتنشر.",
    createCard: "إنشاء بطاقة سعر",
    product: "المنتج",
    selectProduct: "اختر منتج…",
    material: "كود الخامة",
    materialPh: "مثال: white",
    unitPrice: "سعر الوحدة (جنيه)",
    minQty: "أقل كمية (اختياري)",
    maxQty: "أعلى كمية (اختياري)",
    variantId: "معرّف المتغير Variant ID (اختياري)",
    sizeCode: "كود المقاس (اختياري)",
    create: "إنشاء بطاقة مسودة",
    createdCardOk: "اتعملت بطاقة السعر كمسودة. ابعتها للاعتماد لما تجهز.",
    errProduct: "اختر منتج.",
    errMaterial: "كود الخامة مطلوب.",
    errUnitPrice: "سعر الوحدة لازم يكون رقم أكبر من صفر.",
    errRange: "أقل/أعلى كمية لازم تكون أرقام صحيحة موجبة، والأقل ميزيدش عن الأعلى.",
    cards: "بطاقات الأسعار",
    noCards: "لسه مفيش بطاقات أسعار.",
    range: "نطاق الكمية",
    openEnded: "مفتوح",
    variant: "المتغير",
    size: "المقاس",
    createdBy: "أنشأها",
    approvedBy: "اعتمدها",
    rejectedBy: "رفضها",
    rejectReason: "سبب الرفض",
    submit: "إرسال للاعتماد",
    resubmit: "إعادة الإرسال للاعتماد",
    approve: "اعتماد",
    reject: "رفض",
    withdraw: "سحب",
    withdrawnOk: "تم سحب بطاقة السعر.",
    rejectPh: "السبب (مطلوب)",
    errRejectReason: "لازم تكتب سبب للرفض.",
    creatorCannotApprove: "إنت اللي أنشأت البطاقة دي، فمش هتقدر تعتمدها — لازم أدمن تاني يعتمدها.",
    approvedImmutable: "البطاقات المعتمدة ثابتة ومينفعش تتبعت تاني. اعمل بطاقة جديدة لو عايز تغيّر السعر.",
    archivedNote: "بطاقة مؤرشفة — مفيش إجراءات متاحة.",
    submittedOk: "اتبعتت للاعتماد.",
    approvedOk: "تم اعتماد بطاقة السعر.",
    rejectedOk: "تم رفض بطاقة السعر.",
    you: "(إنت)",
  },
} as const

type Lang = keyof typeof STR
type Strings = (typeof STR)[Lang]

const STATUSES: AdminProductStatus[] = [
  "draft",
  "ready_for_review",
  "published",
  "archived",
]

function statusLabel(s: Strings, status: string): string {
  switch (status) {
    case "draft":
      return s.statusDraft
    case "ready_for_review":
      return s.statusReady
    case "published":
      return s.statusPublished
    case "archived":
      return s.statusArchived
    default:
      return status
  }
}

function statusBadge(s: Strings, status: string) {
  const good = status === "published" || status === "approved"
  const bad = status === "rejected" || status === "archived"
  return (
    <Badge
      variant="outline"
      style={
        good
          ? { backgroundColor: MINT, color: DARK_GREEN, borderColor: GREEN }
          : bad
            ? { color: RED, borderColor: RED }
            : { color: NAVY, borderColor: BORDER }
      }
    >
      {statusLabel(s, status)}
    </Badge>
  )
}

/** Derived customer availability under P0 semantics: status is the
 *  sole commercial gate and catalogPreview is display-only
 *  visibility. isActive is a deprecated derived mirror and is
 *  never consulted. */
function availability(s: Strings, p: AdminProduct): { label: string; good: boolean } {
  if (p.status === "published") return { label: s.available, good: true }
  if (p.previewOnly ?? p.catalogPreview) return { label: s.previewOnly, good: false }
  return { label: s.hidden, good: false }
}

/** Allowed status transitions, mirroring the backend lifecycle. */
const STATUS_TRANSITIONS: Record<AdminProductStatus, AdminProductStatus[]> = {
  draft: ["draft", "ready_for_review", "published", "archived"],
  ready_for_review: ["ready_for_review", "draft", "published", "archived"],
  published: ["published", "draft", "archived"],
  archived: ["archived", "draft"],
}

interface ProductForm {
  name: string
  slug: string
  subcategoryId: string
  customisation: string
  productType: string
  boxType: string
  moq: string
  sizeUnit: string
  shortDescription: string
  description: string
  thumbnail: string
  catalogPreview: boolean
  status: AdminProductStatus
  minLength: string
  minWidth: string
  minHeight: string
  maxLength: string
  maxWidth: string
  maxHeight: string
}

const EMPTY_FORM: ProductForm = {
  name: "",
  slug: "",
  subcategoryId: "",
  customisation: "custom",
  productType: "box",
  boxType: "",
  moq: "30",
  sizeUnit: "cm",
  shortDescription: "",
  description: "",
  thumbnail: "",
  catalogPreview: false,
  status: "draft",
  minLength: "",
  minWidth: "",
  minHeight: "",
  maxLength: "",
  maxWidth: "",
  maxHeight: "",
}

function dimValue(
  dims: AdminProduct["minDimensions"],
  axis: "length" | "width" | "height",
): string {
  if (!dims || typeof dims !== "object") return ""
  const v = (dims as Record<string, unknown>)[axis]
  return typeof v === "number" && Number.isFinite(v) ? String(v) : ""
}

function formFromProduct(p: AdminProduct): ProductForm {
  return {
    name: p.name ?? "",
    slug: p.slug ?? "",
    subcategoryId: p.subcategoryId ?? p.subcategory?.id ?? "",
    customisation: p.customisation ?? "custom",
    productType: p.productType ?? "box",
    boxType: p.boxType ?? "",
    moq: p.moq != null ? String(p.moq) : "30",
    sizeUnit: p.sizeUnit ?? "cm",
    shortDescription: p.shortDescription ?? "",
    description: p.description ?? "",
    thumbnail: p.thumbnail ?? "",
    catalogPreview: Boolean(p.catalogPreview),
    status: (STATUSES as string[]).includes(p.status)
      ? (p.status as AdminProductStatus)
      : "draft",
    minLength: dimValue(p.minDimensions, "length"),
    minWidth: dimValue(p.minDimensions, "width"),
    minHeight: dimValue(p.minDimensions, "height"),
    maxLength: dimValue(p.maxDimensions, "length"),
    maxWidth: dimValue(p.maxDimensions, "width"),
    maxHeight: dimValue(p.maxDimensions, "height"),
  }
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

type DimGroup = { length: string; width: string; height: string }

/** Returns undefined for a fully-empty group, null for a partial or
 *  non-positive group, otherwise the parsed dimensions. */
function parseDimGroup(g: DimGroup): AdminProductDimensions | null | undefined {
  const raw = [g.length, g.width, g.height].map((v) => v.trim())
  if (raw.every((v) => v === "")) return undefined
  const nums = raw.map(Number)
  if (raw.some((v) => v === "") || nums.some((n) => !Number.isFinite(n) || n <= 0)) {
    return null
  }
  return { length: nums[0], width: nums[1], height: nums[2] }
}

export default function AdminProductsPage() {
  const { user, isLoading: authLoading } = useAuth()
  const { language, isRTL } = useLanguage()
  const router = useRouter()
  const s = STR[(language === "ar" ? "ar" : "en") as Lang]

  const [products, setProducts] = useState<AdminProduct[]>([])
  const [cards, setCards] = useState<RateCard[]>([])
  const [catalogSubcategories, setCatalogSubcategories] = useState<
    AdminSubcategoryOption[]
  >([])
  const [optionsWarning, setOptionsWarning] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [quoteQty, setQuoteQty] = useState<Record<string, string>>({})
  const [quoteResult, setQuoteResult] = useState<Record<string, string>>({})
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({})
  const [rejectErrors, setRejectErrors] = useState<Record<string, string>>({})
  const [cardForm, setCardForm] = useState({
    productId: "",
    materialCode: "",
    unitPrice: "",
    minQuantity: "",
    maxQuantity: "",
    variantId: "",
    sizeCode: "",
  })
  const [cardFormError, setCardFormError] = useState<string | null>(null)

  // Product create/edit form. editingId null + formOpen = creating.
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingOriginal, setEditingOriginal] = useState<AdminProduct | null>(null)
  const [productForm, setProductForm] = useState<ProductForm>(EMPTY_FORM)
  const [slugTouched, setSlugTouched] = useState(false)
  const [productErrors, setProductErrors] = useState<Record<string, string>>({})
  const formRef = useRef<HTMLDivElement | null>(null)

  // 401 (no session) -> login. A signed-in non-ADMIN gets the 403
  // message below instead of a redirect loop.
  useEffect(() => {
    if (!authLoading && !user) router.push("/login")
  }, [authLoading, user, router])

  const describeError = useCallback(
    (err: unknown): string => {
      if (err instanceof ApiClientError) {
        if (err.status === 401) {
          router.push("/login")
          return err.serverMessage || err.message
        }
        const reason = err.reason ? ` [${err.reason}]` : ""
        return `${err.status}: ${err.serverMessage || err.message}${reason}`
      }
      return err instanceof Error ? err.message : String(err)
    },
    [router],
  )

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    const [prods, rateCards, subcats] = await Promise.allSettled([
      adminProductsApi.listProducts(),
      adminProductsApi.listRateCards(),
      adminProductsApi.listSubcategoryOptions(),
    ])
    if (prods.status === "fulfilled") {
      setProducts(prods.value.data ?? [])
    } else {
      setError(describeError(prods.reason))
    }
    if (rateCards.status === "fulfilled") {
      setCards(rateCards.value.data ?? [])
    } else if (prods.status === "fulfilled") {
      setError(describeError(rateCards.reason))
    }
    if (subcats.status === "fulfilled") {
      setCatalogSubcategories(subcats.value)
      setOptionsWarning(false)
    } else {
      // Options are secondary: the admin list still works and the
      // form falls back to subcategories of existing products (or a
      // manual ID input when there are none).
      setOptionsWarning(true)
    }
    setLoading(false)
  }, [describeError])

  useEffect(() => {
    if (user?.role === "ADMIN") void load()
  }, [user, load])

  // Catalog options merged with subcategories seen on admin
  // products (drafts/archived may sit in categories the public
  // catalog does not expose).
  const subcategoryOptions = useMemo<AdminSubcategoryOption[]>(() => {
    const byId = new Map<string, AdminSubcategoryOption>()
    for (const p of products) {
      const sub = p.subcategory
      const id = p.subcategoryId ?? sub?.id
      if (!id || byId.has(id)) continue
      byId.set(id, {
        id,
        slug: sub?.slug ?? "",
        name: sub?.name ?? id,
        categoryId: sub?.category?.id ?? p.category?.id,
        categoryName: sub?.category?.name ?? p.category?.name,
        categorySlug: sub?.category?.slug ?? p.category?.slug,
      })
    }
    for (const opt of catalogSubcategories) byId.set(opt.id, opt)
    return [...byId.values()].sort((a, b) =>
      `${a.categoryName ?? ""}/${a.name}`.localeCompare(
        `${b.categoryName ?? ""}/${b.name}`,
      ),
    )
  }, [products, catalogSubcategories])

  const run = async (key: string, fn: () => Promise<string | void>) => {
    if (busy !== null) return
    setBusy(key)
    setError(null)
    setNotice(null)
    try {
      const msg = await fn()
      if (msg) setNotice(msg)
      await load()
    } catch (err) {
      setError(describeError(err))
    } finally {
      setBusy(null)
    }
  }

  const scrollToForm = () => {
    requestAnimationFrame(() =>
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
    )
  }

  const openCreate = () => {
    setEditingId(null)
    setEditingOriginal(null)
    setProductForm(EMPTY_FORM)
    setSlugTouched(false)
    setProductErrors({})
    setFormOpen(true)
    scrollToForm()
  }

  const openEdit = async (p: AdminProduct) => {
    if (busy !== null) return
    setBusy(`edit-${p.id}`)
    setError(null)
    let fresh = p
    try {
      const res = await adminProductsApi.getProduct(p.id)
      if (res.data) fresh = res.data
    } catch (err) {
      // Fall back to the list row so editing is not blocked, but
      // surface that the detail fetch failed.
      setError(describeError(err))
    } finally {
      setBusy(null)
    }
    setEditingId(fresh.id)
    setEditingOriginal(fresh)
    setProductForm(formFromProduct(fresh))
    setSlugTouched(true)
    setProductErrors({})
    setFormOpen(true)
    scrollToForm()
  }

  const closeForm = () => {
    setFormOpen(false)
    setEditingId(null)
    setEditingOriginal(null)
    setProductForm(EMPTY_FORM)
    setProductErrors({})
  }

  const setField = <K extends keyof ProductForm>(key: K, value: ProductForm[K]) => {
    setProductForm((f) => {
      const next = { ...f, [key]: value }
      if (key === "name" && !editingId && !slugTouched) {
        next.slug = slugify(String(value))
      }
      return next
    })
    setProductErrors((e) => ({ ...e, [key]: "" }))
  }

  const validateProductForm = (): {
    errors: Record<string, string>
    payload: AdminProductCreateInput | null
  } => {
    const f = productForm
    const errors: Record<string, string> = {}
    if (!f.name.trim()) errors.name = s.errName
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(f.slug.trim())) errors.slug = s.errSlug
    if (!f.subcategoryId.trim()) errors.subcategoryId = s.errSubcategory
    const moq = Number(f.moq)
    if (!Number.isInteger(moq) || moq < 1) errors.moq = s.errMoq
    if (f.boxType.trim() && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(f.boxType.trim())) {
      errors.boxType = s.errBoxType
    }
    const thumbnail = f.thumbnail.trim()
    if (thumbnail && !/^https?:\/\/\S+$/.test(thumbnail) && !thumbnail.startsWith("/")) {
      errors.thumbnail = s.errThumbnail
    }
    const minDims = parseDimGroup({
      length: f.minLength,
      width: f.minWidth,
      height: f.minHeight,
    })
    const maxDims = parseDimGroup({
      length: f.maxLength,
      width: f.maxWidth,
      height: f.maxHeight,
    })
    if (minDims === null || maxDims === null) {
      errors.dimensions = s.errDimensions
    } else if (
      minDims &&
      maxDims &&
      (["length", "width", "height"] as const).some(
        (axis) => minDims[axis] > maxDims[axis],
      )
    ) {
      errors.dimensions = s.errDimensions
    } else if (
      f.status === "published" &&
      f.customisation === "custom" &&
      (!minDims || !maxDims)
    ) {
      errors.dimensions = s.errDimensionsPublish
    }
    if (Object.keys(errors).length > 0) return { errors, payload: null }
    return {
      errors,
      payload: {
        subcategoryId: f.subcategoryId.trim(),
        slug: f.slug.trim(),
        name: f.name.trim(),
        shortDescription: f.shortDescription.trim() || null,
        description: f.description.trim() || null,
        customisation: f.customisation as AdminProductCreateInput["customisation"],
        productType: f.productType,
        boxType: f.boxType.trim() || null,
        moq,
        sizeUnit: f.sizeUnit,
        minDimensions: minDims ?? null,
        maxDimensions: maxDims ?? null,
        thumbnail: thumbnail || null,
        status: f.status,
        catalogPreview: f.catalogPreview,
      },
    }
  }

  const onSaveProduct = async () => {
    if (busy !== null) return
    const { errors, payload } = validateProductForm()
    setProductErrors(errors)
    if (!payload) return
    setBusy("save-product")
    setError(null)
    setNotice(null)
    try {
      if (!editingId) {
        // One strict POST: status/catalogPreview are accepted at
        // create, and publishing there runs publish validation.
        await adminProductsApi.createProduct(payload)
        setNotice(s.createdOk)
      } else {
        // Diff-only PATCH: unchanged fields are not resent.
        const originalPayload = editingOriginal
          ? validatePayloadOf(editingOriginal)
          : ({} as Record<string, unknown>)
        const patch: Record<string, unknown> = {}
        for (const [key, value] of Object.entries(payload)) {
          if (
            JSON.stringify(value ?? null) !==
            JSON.stringify(originalPayload[key] ?? null)
          ) {
            patch[key] = value
          }
        }
        if (Object.keys(patch).length === 0) {
          setProductErrors({ form: s.noChanges })
          return
        }
        await adminProductsApi.updateProduct(
          editingId,
          patch as AdminProductUpdateInput,
        )
        setNotice(s.updatedOk)
      }
      closeForm()
      await load()
    } catch (err) {
      setError(describeError(err))
      // Refresh the list so a partially-applied create/edit is
      // visible and can be continued instead of duplicated.
      await load()
    } finally {
      setBusy(null)
    }
  }

  const onPublish = (p: AdminProduct) =>
    run(`publish-${p.id}`, async () => {
      const res = await adminProductsApi.publish(p.id)
      const warnings: string[] = (res as { warnings?: string[] }).warnings ?? []
      return warnings.length
        ? `${s.publishedOk} ${s.warnings}: ${warnings.join("; ")}`
        : s.publishedOk
    })

  const onUnpublish = (p: AdminProduct) =>
    run(`unpublish-${p.id}`, async () => {
      await adminProductsApi.unpublish(p.id)
      return s.unpublishedOk
    })

  const onQuoteCheck = async (p: AdminProduct) => {
    if (busy !== null) return
    const qty = Number(quoteQty[p.id] ?? p.moq)
    setBusy(`quote-${p.id}`)
    setError(null)
    try {
      const res = await adminProductsApi.quote(p.slug, { quantity: qty })
      const data = res.data ?? {}
      if (data.status === "quote_required" || data.quoteRequired) {
        setQuoteResult((r) => ({ ...r, [p.id]: s.quoteRequired }))
      } else {
        const unit = data.unitPrice ?? data.breakdown?.unitPrice
        const total = data.totalPrice ?? data.breakdown?.totalPrice
        setQuoteResult((r) => ({
          ...r,
          [p.id]: `${s.quotePriced}: ${unit ?? "—"} ${data.material?.currency ?? "EGP"} / ${s.unit} · ${s.total} ${total ?? "—"}`,
        }))
      }
    } catch (err) {
      // QUOTE_REQUIRED is an expected pricing outcome, not a failure:
      // the customer-facing answer is "Price on request".
      if (
        err instanceof ApiClientError &&
        (err.reason === "QUOTE_REQUIRED" ||
          err.serverMessage?.startsWith("QUOTE_REQUIRED"))
      ) {
        setQuoteResult((r) => ({ ...r, [p.id]: s.quoteRequired }))
      } else {
        setQuoteResult((r) => ({ ...r, [p.id]: describeError(err) }))
      }
    } finally {
      setBusy(null)
    }
  }

  const onCreateCard = async () => {
    setCardFormError(null)
    const unitPrice = Number(cardForm.unitPrice)
    const min =
      cardForm.minQuantity.trim() === "" ? null : Number(cardForm.minQuantity)
    const max =
      cardForm.maxQuantity.trim() === "" ? null : Number(cardForm.maxQuantity)
    if (!cardForm.productId) return setCardFormError(s.errProduct)
    if (!cardForm.materialCode.trim()) return setCardFormError(s.errMaterial)
    if (!Number.isFinite(unitPrice) || unitPrice <= 0)
      return setCardFormError(s.errUnitPrice)
    const badQty = (v: number | null) =>
      v !== null && (!Number.isInteger(v) || v < 1)
    if (badQty(min) || badQty(max) || (min !== null && max !== null && min > max)) {
      return setCardFormError(s.errRange)
    }
    await run("create-card", async () => {
      await adminProductsApi.createRateCard({
        productId: cardForm.productId,
        materialCode: cardForm.materialCode.trim(),
        unitPrice,
        minQuantity: min,
        maxQuantity: max,
        variantId: cardForm.variantId.trim() || null,
        sizeCode: cardForm.sizeCode.trim() || null,
      })
      setCardForm((f) => ({ ...f, unitPrice: "", minQuantity: "", maxQuantity: "" }))
      return s.createdCardOk
    })
  }

  const onReject = async (card: RateCard) => {
    const reason = (rejectReasons[card.id] ?? "").trim()
    if (!reason) {
      setRejectErrors((e) => ({ ...e, [card.id]: s.errRejectReason }))
      return
    }
    setRejectErrors((e) => ({ ...e, [card.id]: "" }))
    await run(`reject-${card.id}`, async () => {
      await adminProductsApi.rejectRateCard(card.id, reason)
      return s.rejectedOk
    })
  }

  const fmtDate = (iso: string | null) =>
    iso
      ? new Date(iso).toLocaleString(language === "ar" ? "ar-EG-u-nu-latn" : "en-GB")
      : "—"

  const productName = (id: string) =>
    products.find((p) => p.id === id)?.name ?? id

  if (authLoading || !user) {
    return (
      <main dir={isRTL ? "rtl" : "ltr"} className="p-6" style={{ color: NAVY }}>
        {s.loading}
      </main>
    )
  }

  if (user.role !== "ADMIN") {
    return (
      <main dir={isRTL ? "rtl" : "ltr"} className="p-6">
        <Card style={{ borderColor: BORDER }}>
          <CardContent className="pt-6" style={{ color: NAVY }}>
            {s.forbidden}
          </CardContent>
        </Card>
      </main>
    )
  }

  const selectClass =
    "flex h-10 w-full rounded-md border bg-transparent px-3 py-2 text-sm"
  const textareaClass =
    "flex w-full rounded-md border bg-transparent px-3 py-2 text-sm"
  const fieldError = (key: string) =>
    productErrors[key] ? (
      <p className="mt-1 text-sm text-red-700" role="alert">
        {productErrors[key]}
      </p>
    ) : null
  const productTypes = ["box", "bag", "label"]
  if (productForm.productType && !productTypes.includes(productForm.productType)) {
    productTypes.push(productForm.productType)
  }
  const customisations: { value: string; label: string }[] = [
    { value: "custom", label: s.customisationCustom },
    { value: "plain", label: s.customisationPlain },
    { value: "pre_printed", label: s.customisationPrePrinted },
  ]
  if (!customisations.some((c) => c.value === productForm.customisation)) {
    customisations.push({
      value: productForm.customisation,
      label: productForm.customisation,
    })
  }

  const dimInputs = (
    legend: string,
    keys: { length: keyof ProductForm; width: keyof ProductForm; height: keyof ProductForm },
    idPrefix: string,
  ) => (
    <fieldset className="rounded-md border p-3" style={{ borderColor: BORDER }}>
      <legend className="px-1 text-sm font-medium">{legend}</legend>
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            ["length", s.length],
            ["width", s.width],
            ["height", s.height],
          ] as const
        ).map(([axis, label]) => (
          <div key={axis}>
            <Label htmlFor={`${idPrefix}-${axis}`}>{label}</Label>
            <Input
              id={`${idPrefix}-${axis}`}
              type="number"
              min="0"
              step="any"
              inputMode="decimal"
              dir="ltr"
              value={String(productForm[keys[axis]])}
              onChange={(e) => setField(keys[axis], e.target.value)}
            />
          </div>
        ))}
      </div>
    </fieldset>
  )

  return (
    <main dir={isRTL ? "rtl" : "ltr"} className="space-y-6 p-6" style={{ color: NAVY }}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{s.title}</h1>
          <p className="mt-1 max-w-3xl text-sm">{s.subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            style={{ backgroundColor: GREEN, color: "#fff" }}
            onClick={openCreate}
            disabled={busy !== null}
          >
            {s.newProduct}
          </Button>
          <Button
            variant="outline"
            style={{ borderColor: GREEN, color: DARK_GREEN }}
            onClick={() => void load()}
            disabled={loading || busy !== null}
          >
            {s.refresh}
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div
          className="rounded-md border p-3 text-sm"
          style={{ backgroundColor: MINT, borderColor: GREEN, color: DARK_GREEN }}
          role="status"
        >
          {notice}
        </div>
      )}
      {optionsWarning && (
        <div
          className="rounded-md border p-3 text-sm"
          style={{ backgroundColor: MINT, borderColor: BORDER, color: DARK_GREEN }}
          role="status"
        >
          {s.subcategoryOptionsWarning}
        </div>
      )}

      {/* Create / edit product */}
      {formOpen && (
        <div ref={formRef}>
          <Card style={{ borderColor: BORDER }}>
            <CardHeader>
              <CardTitle>{editingId ? s.editProduct : s.createProduct}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <Label htmlFor="pf-name">{s.name} *</Label>
                  <Input
                    id="pf-name"
                    value={productForm.name}
                    aria-invalid={Boolean(productErrors.name)}
                    onChange={(e) => setField("name", e.target.value)}
                  />
                  {fieldError("name")}
                </div>
                <div>
                  <Label htmlFor="pf-slug">{s.slug} *</Label>
                  <Input
                    id="pf-slug"
                    dir="ltr"
                    value={productForm.slug}
                    aria-invalid={Boolean(productErrors.slug)}
                    onChange={(e) => {
                      setSlugTouched(true)
                      setField("slug", e.target.value)
                    }}
                  />
                  <p className="mt-1 text-xs opacity-80">{s.slugHint}</p>
                  {fieldError("slug")}
                </div>
                <div>
                  <Label htmlFor="pf-subcategory">
                    {subcategoryOptions.length > 0
                      ? s.subcategory
                      : s.subcategoryIdManual}{" "}
                    *
                  </Label>
                  {subcategoryOptions.length > 0 ? (
                    <select
                      id="pf-subcategory"
                      className={selectClass}
                      style={{ borderColor: BORDER }}
                      value={productForm.subcategoryId}
                      aria-invalid={Boolean(productErrors.subcategoryId)}
                      onChange={(e) => setField("subcategoryId", e.target.value)}
                    >
                      <option value="">{s.selectSubcategory}</option>
                      {subcategoryOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.categoryName ? `${opt.categoryName} / ` : ""}
                          {opt.name}
                          {opt.slug ? ` (${opt.slug})` : ""}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <>
                      <Input
                        id="pf-subcategory"
                        dir="ltr"
                        value={productForm.subcategoryId}
                        aria-invalid={Boolean(productErrors.subcategoryId)}
                        onChange={(e) => setField("subcategoryId", e.target.value)}
                      />
                      <p className="mt-1 text-xs opacity-80">
                        {s.subcategoryManualHint}
                      </p>
                    </>
                  )}
                  {fieldError("subcategoryId")}
                </div>
                <div>
                  <Label htmlFor="pf-customisation">{s.customisation}</Label>
                  <select
                    id="pf-customisation"
                    className={selectClass}
                    style={{ borderColor: BORDER }}
                    value={productForm.customisation}
                    onChange={(e) => setField("customisation", e.target.value)}
                  >
                    {customisations.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label htmlFor="pf-product-type">{s.productType}</Label>
                  <select
                    id="pf-product-type"
                    className={selectClass}
                    style={{ borderColor: BORDER }}
                    value={productForm.productType}
                    onChange={(e) => setField("productType", e.target.value)}
                  >
                    {productTypes.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label htmlFor="pf-box-type">{s.boxType}</Label>
                  <Input
                    id="pf-box-type"
                    dir="ltr"
                    list="pf-box-type-options"
                    value={productForm.boxType}
                    onChange={(e) => setField("boxType", e.target.value)}
                  />
                  <datalist id="pf-box-type-options">
                    {[
                      "mailer-box",
                      "folding-carton",
                      "rigid-box",
                      "shipping-box",
                      "paper-bag",
                      "poly-mailer",
                      "label",
                    ].map((t) => (
                      <option key={t} value={t} />
                    ))}
                  </datalist>
                  <p className="mt-1 text-xs opacity-80">{s.boxTypeHint}</p>
                  {fieldError("boxType")}
                </div>
                <div>
                  <Label htmlFor="pf-moq">{s.moq} *</Label>
                  <Input
                    id="pf-moq"
                    type="number"
                    min="1"
                    step="1"
                    inputMode="numeric"
                    dir="ltr"
                    value={productForm.moq}
                    aria-invalid={Boolean(productErrors.moq)}
                    onChange={(e) => setField("moq", e.target.value)}
                  />
                  {fieldError("moq")}
                </div>
                <div>
                  <Label htmlFor="pf-size-unit">{s.sizeUnit}</Label>
                  <select
                    id="pf-size-unit"
                    className={selectClass}
                    style={{ borderColor: BORDER }}
                    value={productForm.sizeUnit}
                    onChange={(e) => setField("sizeUnit", e.target.value)}
                  >
                    {["cm", "mm", "inch"].map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label htmlFor="pf-status">{s.statusTransition}</Label>
                  <select
                    id="pf-status"
                    className={selectClass}
                    style={{ borderColor: BORDER }}
                    value={productForm.status}
                    onChange={(e) =>
                      setField("status", e.target.value as AdminProductStatus)
                    }
                  >
                    {(editingOriginal
                      ? STATUS_TRANSITIONS[
                          (STATUSES as string[]).includes(editingOriginal.status)
                            ? (editingOriginal.status as AdminProductStatus)
                            : "draft"
                        ]
                      : STATUSES
                    ).map((st) => (
                      <option key={st} value={st}>
                        {statusLabel(s, st)}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-xs opacity-80">{s.statusHint}</p>
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                  <Label htmlFor="pf-short-description">{s.shortDescription}</Label>
                  <textarea
                    id="pf-short-description"
                    className={textareaClass}
                    style={{ borderColor: BORDER }}
                    rows={2}
                    value={productForm.shortDescription}
                    onChange={(e) => setField("shortDescription", e.target.value)}
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                  <Label htmlFor="pf-description">{s.description}</Label>
                  <textarea
                    id="pf-description"
                    className={textareaClass}
                    style={{ borderColor: BORDER }}
                    rows={4}
                    value={productForm.description}
                    onChange={(e) => setField("description", e.target.value)}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label htmlFor="pf-thumbnail">{s.thumbnail}</Label>
                  <Input
                    id="pf-thumbnail"
                    dir="ltr"
                    value={productForm.thumbnail}
                    aria-invalid={Boolean(productErrors.thumbnail)}
                    onChange={(e) => setField("thumbnail", e.target.value)}
                  />
                  {fieldError("thumbnail")}
                </div>
                {productForm.thumbnail.trim() && !productErrors.thumbnail && (
                  <div className="flex items-end">
                    {/* Plain img: thumbnail hosts are admin-entered and
                        not in the Next image allowlist. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={productForm.thumbnail.trim()}
                      alt=""
                      className="h-16 w-16 rounded-md border object-cover"
                      style={{ borderColor: BORDER }}
                    />
                  </div>
                )}
                {dimInputs(
                  `${s.minDimensions} (${productForm.sizeUnit})`,
                  { length: "minLength", width: "minWidth", height: "minHeight" },
                  "pf-min",
                )}
                {dimInputs(
                  `${s.maxDimensions} (${productForm.sizeUnit})`,
                  { length: "maxLength", width: "maxWidth", height: "maxHeight" },
                  "pf-max",
                )}
                <div className="space-y-3">
                  <div>
                    <label className="flex items-start gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="mt-1"
                        style={{ accentColor: GREEN }}
                        checked={productForm.catalogPreview}
                        onChange={(e) =>
                          setField("catalogPreview", e.target.checked)
                        }
                      />
                      <span>
                        <span className="font-medium">{s.catalogPreview}</span>
                        <span className="block text-xs opacity-80">
                          {s.catalogPreviewHint}
                        </span>
                      </span>
                    </label>
                  </div>
                </div>
              </div>
              <p className="mt-3 text-xs opacity-80">{s.dimensionsHint}</p>
              {fieldError("dimensions")}
              {fieldError("form")}
              <div className="mt-4 flex flex-wrap gap-2">
                <Button
                  style={{ backgroundColor: GREEN, color: "#fff" }}
                  disabled={busy !== null}
                  onClick={() => void onSaveProduct()}
                >
                  {busy === "save-product"
                    ? s.loading
                    : editingId
                      ? s.saveEdit
                      : s.saveCreate}
                </Button>
                <Button
                  variant="outline"
                  style={{ borderColor: NAVY, color: NAVY }}
                  disabled={busy !== null}
                  onClick={closeForm}
                >
                  {s.cancel}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Products */}
      <Card style={{ borderColor: BORDER }}>
        <CardHeader>
          <CardTitle>{s.products}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {loading && <p className="text-sm">{s.loading}</p>}
          {!loading && products.length === 0 && <p className="text-sm">{s.noProducts}</p>}
          {products.map((p) => {
            const avail = availability(s, p)
            const categoryName = p.category?.name ?? p.subcategory?.category?.name
            const minD = p.minDimensions as AdminProductDimensions | null | undefined
            const maxD = p.maxDimensions as AdminProductDimensions | null | undefined
            return (
              <div key={p.id} className="rounded-md border p-4" style={{ borderColor: BORDER }}>
                <div className="flex flex-wrap items-center gap-2">
                  {p.thumbnail && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={p.thumbnail}
                      alt=""
                      className="h-10 w-10 rounded-md border object-cover"
                      style={{ borderColor: BORDER }}
                    />
                  )}
                  <span className="font-medium">{p.name}</span>
                  <span className="text-xs opacity-70" dir="ltr">{p.slug}</span>
                  {statusBadge(s, p.status)}
                  <Badge
                    variant="outline"
                    style={
                      avail.good
                        ? { backgroundColor: MINT, color: DARK_GREEN, borderColor: GREEN }
                        : { borderColor: BORDER, color: NAVY }
                    }
                  >
                    {avail.label}
                  </Badge>
                  {p.catalogPreview && (
                    <Badge variant="outline" style={{ borderColor: BORDER, color: NAVY }}>
                      {s.preview}
                    </Badge>
                  )}
                </div>
                <p className="mt-2 text-sm">
                  {(categoryName || p.subcategory?.name) && (
                    <>
                      {s.category}:{" "}
                      {[categoryName, p.subcategory?.name]
                        .filter(Boolean)
                        .join(" / ")}{" "}
                      ·{" "}
                    </>
                  )}
                  <span dir="ltr">
                    {p.productType}
                    {p.boxType ? ` / ${p.boxType}` : ""} / {p.customisation}
                  </span>{" "}
                  · {s.moq}: {p.moq} ·{" "}
                  {p.priceFrom != null
                    ? `${s.priceFrom} ${p.priceFrom} EGP`
                    : s.priceOnRequest}
                </p>
                {(minD || maxD) && (
                  <p className="mt-1 text-sm" dir="ltr">
                    {s.dimensions}:{" "}
                    {minD
                      ? `${minD.length}×${minD.width}×${minD.height}`
                      : "—"}{" "}
                    –{" "}
                    {maxD
                      ? `${maxD.length}×${maxD.width}×${maxD.height}`
                      : "—"}{" "}
                    {p.sizeUnit}
                  </p>
                )}
                {p.shortDescription && (
                  <p className="mt-1 text-sm opacity-80">{p.shortDescription}</p>
                )}
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <Button
                    variant="outline"
                    style={{ borderColor: GREEN, color: DARK_GREEN }}
                    disabled={busy !== null}
                    onClick={() => void openEdit(p)}
                  >
                    {busy === `edit-${p.id}` ? s.loading : s.edit}
                  </Button>
                  {p.status === "published" ? (
                    <Button
                      variant="outline"
                      style={{ borderColor: NAVY, color: NAVY }}
                      disabled={busy !== null}
                      onClick={() => void onUnpublish(p)}
                    >
                      {busy === `unpublish-${p.id}` ? s.loading : s.unpublish}
                    </Button>
                  ) : p.status === "archived" ? (
                    <span className="text-sm opacity-80">{s.archivedHint}</span>
                  ) : (
                    <Button
                      style={{ backgroundColor: GREEN, color: "#fff" }}
                      disabled={busy !== null}
                      onClick={() => void onPublish(p)}
                    >
                      {busy === `publish-${p.id}` ? s.loading : s.publish}
                    </Button>
                  )}
                  <div className="flex items-end gap-2">
                    <div>
                      <Label htmlFor={`qty-${p.id}`}>{s.quantity}</Label>
                      <Input
                        id={`qty-${p.id}`}
                        type="number"
                        min={1}
                        className="w-28"
                        value={quoteQty[p.id] ?? String(p.moq)}
                        onChange={(e) =>
                          setQuoteQty((q) => ({ ...q, [p.id]: e.target.value }))
                        }
                      />
                    </div>
                    <Button
                      variant="outline"
                      style={{ borderColor: GREEN, color: DARK_GREEN }}
                      disabled={busy !== null}
                      onClick={() => void onQuoteCheck(p)}
                    >
                      {busy === `quote-${p.id}` ? s.loading : s.check}
                    </Button>
                  </div>
                </div>
                {quoteResult[p.id] && (
                  <p className="mt-2 text-sm" role="status">
                    <span className="font-medium">{s.quoteCheck}:</span> {quoteResult[p.id]}
                  </p>
                )}
              </div>
            )
          })}
        </CardContent>
      </Card>

      {/* Create Rate Card */}
      <Card style={{ borderColor: BORDER }}>
        <CardHeader>
          <CardTitle>{s.createCard}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <Label htmlFor="rc-product">{s.product}</Label>
              <select
                id="rc-product"
                className={selectClass}
                style={{ borderColor: BORDER }}
                value={cardForm.productId}
                onChange={(e) => setCardForm((f) => ({ ...f, productId: e.target.value }))}
              >
                <option value="">{s.selectProduct}</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({statusLabel(s, p.status)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="rc-material">{s.material}</Label>
              <Input
                id="rc-material"
                placeholder={s.materialPh}
                value={cardForm.materialCode}
                onChange={(e) => setCardForm((f) => ({ ...f, materialCode: e.target.value }))}
              />
            </div>
            <div>
              <Label htmlFor="rc-price">{s.unitPrice}</Label>
              <Input
                id="rc-price"
                type="number"
                min="0"
                step="any"
                value={cardForm.unitPrice}
                onChange={(e) => setCardForm((f) => ({ ...f, unitPrice: e.target.value }))}
              />
            </div>
            <div>
              <Label htmlFor="rc-min">{s.minQty}</Label>
              <Input
                id="rc-min"
                type="number"
                min="1"
                step="1"
                value={cardForm.minQuantity}
                onChange={(e) => setCardForm((f) => ({ ...f, minQuantity: e.target.value }))}
              />
            </div>
            <div>
              <Label htmlFor="rc-max">{s.maxQty}</Label>
              <Input
                id="rc-max"
                type="number"
                min="1"
                step="1"
                value={cardForm.maxQuantity}
                onChange={(e) => setCardForm((f) => ({ ...f, maxQuantity: e.target.value }))}
              />
            </div>
            <div>
              <Label htmlFor="rc-variant">{s.variantId}</Label>
              <Input
                id="rc-variant"
                value={cardForm.variantId}
                onChange={(e) => setCardForm((f) => ({ ...f, variantId: e.target.value }))}
              />
            </div>
            <div>
              <Label htmlFor="rc-size">{s.sizeCode}</Label>
              <Input
                id="rc-size"
                value={cardForm.sizeCode}
                onChange={(e) => setCardForm((f) => ({ ...f, sizeCode: e.target.value }))}
              />
            </div>
          </div>
          {cardFormError && (
            <p className="mt-3 text-sm text-red-700" role="alert">{cardFormError}</p>
          )}
          <Button
            className="mt-4"
            style={{ backgroundColor: GREEN, color: "#fff" }}
            disabled={busy !== null}
            onClick={() => void onCreateCard()}
          >
            {busy === "create-card" ? s.loading : s.create}
          </Button>
        </CardContent>
      </Card>

      {/* Rate Cards list */}
      <Card style={{ borderColor: BORDER }}>
        <CardHeader>
          <CardTitle>{s.cards}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {loading && <p className="text-sm">{s.loading}</p>}
          {!loading && cards.length === 0 && <p className="text-sm">{s.noCards}</p>}
          {cards.map((card) => {
            const isCreator = card.createdById === user.id
            const canSubmit = card.status === "draft" || card.status === "rejected"
            return (
              <div key={card.id} className="rounded-md border p-4" style={{ borderColor: BORDER }}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{productName(card.productId)}</span>
                  {statusBadge(s, card.status)}
                  <span className="text-sm" dir="ltr">{card.materialCode}</span>
                </div>
                <p className="mt-2 text-sm">
                  {card.unitPrice} {card.currency} / {s.unit} · {s.range}:{" "}
                  {card.minQuantity ?? s.openEnded} – {card.maxQuantity ?? s.openEnded}
                  {card.variantId && <> · {s.variant}: <span dir="ltr">{card.variantId}</span></>}
                  {card.sizeCode && <> · {s.size}: <span dir="ltr">{card.sizeCode}</span></>}
                </p>
                <p className="mt-1 text-xs opacity-80">
                  {s.createdBy}: <span dir="ltr">{card.createdById}</span>
                  {isCreator && ` ${s.you}`} · {fmtDate(card.createdAt)}
                </p>
                {card.status === "approved" && (
                  <p className="mt-1 text-xs" style={{ color: DARK_GREEN }}>
                    {s.approvedBy}: <span dir="ltr">{card.approvedById ?? "—"}</span> ·{" "}
                    {fmtDate(card.approvedAt)}
                  </p>
                )}
                {card.status === "rejected" && (
                  <p className="mt-1 text-sm text-red-700">
                    {s.rejectReason}: {card.rejectReason ?? "—"} · {s.rejectedBy}:{" "}
                    <span dir="ltr">{card.rejectedById ?? "—"}</span> · {fmtDate(card.rejectedAt)}
                  </p>
                )}

                <div className="mt-3 flex flex-wrap items-end gap-2">
                  {canSubmit && (
                    <Button
                      style={{ backgroundColor: GREEN, color: "#fff" }}
                      disabled={busy !== null}
                      onClick={() =>
                        void run(`submit-${card.id}`, async () => {
                          await adminProductsApi.submitRateCard(card.id)
                          return s.submittedOk
                        })
                      }
                    >
                      {busy === `submit-${card.id}`
                        ? s.loading
                        : card.status === "rejected"
                          ? s.resubmit
                          : s.submit}
                    </Button>
                  )}
                  {isCreator && (card.status === "draft" || card.status === "pending_approval") && (
                    <Button
                      variant="outline"
                      disabled={busy !== null}
                      onClick={() =>
                        void run(`withdraw-${card.id}`, async () => {
                          await adminProductsApi.withdrawRateCard(card.id)
                          return s.withdrawnOk
                        })
                      }
                    >
                      {busy === `withdraw-${card.id}` ? s.loading : s.withdraw}
                    </Button>
                  )}
                  {card.status === "pending_approval" && (
                    <>
                      <Button
                        style={{ backgroundColor: GREEN, color: "#fff" }}
                        disabled={busy !== null || isCreator}
                        onClick={() =>
                          void run(`approve-${card.id}`, async () => {
                            await adminProductsApi.approveRateCard(card.id)
                            return s.approvedOk
                          })
                        }
                      >
                        {busy === `approve-${card.id}` ? s.loading : s.approve}
                      </Button>
                      <div className="flex items-end gap-2">
                        <div>
                          <Label htmlFor={`reject-${card.id}`}>{s.rejectReason}</Label>
                          <Input
                            id={`reject-${card.id}`}
                            className="w-56"
                            placeholder={s.rejectPh}
                            value={rejectReasons[card.id] ?? ""}
                            onChange={(e) =>
                              setRejectReasons((r) => ({ ...r, [card.id]: e.target.value }))
                            }
                          />
                        </div>
                        <Button
                          variant="outline"
                          style={{ borderColor: RED, color: RED }}
                          disabled={busy !== null || isCreator}
                          onClick={() => void onReject(card)}
                        >
                          {busy === `reject-${card.id}` ? s.loading : s.reject}
                        </Button>
                      </div>
                    </>
                  )}
                </div>
                {card.status === "pending_approval" && isCreator && (
                  <p className="mt-2 text-sm" style={{ color: DARK_GREEN }}>
                    {s.creatorCannotApprove}
                  </p>
                )}
                {rejectErrors[card.id] && (
                  <p className="mt-2 text-sm text-red-700" role="alert">
                    {rejectErrors[card.id]}
                  </p>
                )}
                {card.status === "approved" && (
                  <p className="mt-2 text-sm" style={{ color: DARK_GREEN }}>
                    {s.approvedImmutable}
                  </p>
                )}
                {card.status === "archived" && (
                  <p className="mt-2 text-sm">{s.archivedNote}</p>
                )}
              </div>
            )
          })}
        </CardContent>
      </Card>
    </main>
  )
}

/** Normalizes an existing product into the create-payload shape so
 *  the edit form can send a diff-only PATCH. */
function validatePayloadOf(p: AdminProduct): Record<string, unknown> {
  const dims = (d: AdminProduct["minDimensions"]) => {
    if (!d || typeof d !== "object") return null
    const rec = d as Record<string, unknown>
    const nums = ["length", "width", "height"].map((axis) => rec[axis])
    return nums.every((n) => typeof n === "number" && Number.isFinite(n))
      ? { length: nums[0], width: nums[1], height: nums[2] }
      : null
  }
  return {
    subcategoryId: p.subcategoryId ?? p.subcategory?.id ?? "",
    slug: p.slug,
    name: p.name,
    shortDescription: p.shortDescription ?? null,
    description: p.description ?? null,
    customisation: p.customisation,
    productType: p.productType,
    boxType: p.boxType ?? null,
    moq: p.moq,
    sizeUnit: p.sizeUnit,
    minDimensions: dims(p.minDimensions),
    maxDimensions: dims(p.maxDimensions),
    thumbnail: p.thumbnail ?? null,
    status: p.status,
    catalogPreview: Boolean(p.catalogPreview),
  }
}
