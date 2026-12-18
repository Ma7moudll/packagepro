"use client"

import { useCallback, useEffect, useState } from "react"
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
  type AdminCatalogProduct,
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

const STR = {
  en: {
    title: "Products & Rate Cards",
    subtitle:
      "Publish only validated products. A numeric price requires an approved exact-match Rate Card; otherwise the customer sees Price on request.",
    noCreateEdit:
      "Note: there is no admin product create/edit endpoint yet. Products below come from the public catalog; this page can only publish/unpublish them and manage Rate Cards.",
    loading: "Loading…",
    refresh: "Refresh",
    forbidden: "403 — This page is for ADMIN accounts only. Your account does not have access.",
    products: "Products",
    noProducts: "No products returned by the catalog.",
    status: "Status",
    isActive: "isActive",
    notExposed: "not exposed by catalog API",
    active: "active",
    inactive: "inactive",
    preview: "catalog preview",
    previewOnly: "preview only",
    moq: "MOQ",
    priceFrom: "Price from",
    priceOnRequest: "Price on request",
    publish: "Publish",
    unpublish: "Unpublish",
    publishedOk: "Published.",
    unpublishedOk: "Unpublished (back to draft).",
    warnings: "Warnings",
    quoteCheck: "Quote check",
    quantity: "Quantity",
    check: "Check quote",
    quoteRequired: "QUOTE_REQUIRED — Price on request (no approved exact-match Rate Card).",
    quotePriced: "Priced",
    unit: "unit",
    total: "total",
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
    createdOk: "Rate Card created as draft. Submit it for approval when ready.",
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
      "انشر المنتجات المتحقق منها فقط. السعر الرقمي يحتاج بطاقة سعر معتمدة ومطابقة تمامًا؛ غير كده العميل هيشوف «السعر عند الطلب».",
    noCreateEdit:
      "ملحوظة: لسه مفيش endpoint لإنشاء أو تعديل منتج من الأدمن. المنتجات اللي تحت جاية من الكتالوج العام؛ الصفحة دي تقدر تنشر/تلغي نشر وتدير بطاقات الأسعار بس.",
    loading: "جاري التحميل…",
    refresh: "تحديث",
    forbidden: "403 — الصفحة دي لحسابات ADMIN بس. حسابك مالوش صلاحية.",
    products: "المنتجات",
    noProducts: "الكتالوج مرجعش أي منتجات.",
    status: "الحالة",
    isActive: "isActive",
    notExposed: "غير معروض من Catalog API",
    active: "مفعّل",
    inactive: "غير مفعّل",
    preview: "معاينة في الكتالوج",
    previewOnly: "معاينة فقط",
    moq: "الحد الأدنى للطلب",
    priceFrom: "السعر يبدأ من",
    priceOnRequest: "السعر عند الطلب",
    publish: "نشر",
    unpublish: "إلغاء النشر",
    publishedOk: "تم النشر.",
    unpublishedOk: "تم إلغاء النشر (رجع مسودة).",
    warnings: "تحذيرات",
    quoteCheck: "فحص عرض السعر",
    quantity: "الكمية",
    check: "افحص السعر",
    quoteRequired: "QUOTE_REQUIRED — السعر عند الطلب (مفيش بطاقة سعر معتمدة ومطابقة تمامًا).",
    quotePriced: "له سعر",
    unit: "للوحدة",
    total: "الإجمالي",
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
    createdOk: "اتعملت بطاقة السعر كمسودة. ابعتها للاعتماد لما تجهز.",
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

function statusBadge(status: string) {
  const good = status === "published" || status === "approved"
  const bad = status === "rejected"
  return (
    <Badge
      variant="outline"
      style={
        good
          ? { backgroundColor: MINT, color: DARK_GREEN, borderColor: GREEN }
          : bad
            ? { color: "#B42318", borderColor: "#B42318" }
            : { color: NAVY, borderColor: BORDER }
      }
    >
      {status}
    </Badge>
  )
}

export default function AdminProductsPage() {
  const { user, isLoading: authLoading } = useAuth()
  const { language, isRTL } = useLanguage()
  const router = useRouter()
  const s = STR[(language === "ar" ? "ar" : "en") as Lang]

  const [products, setProducts] = useState<AdminCatalogProduct[]>([])
  const [cards, setCards] = useState<RateCard[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [quoteQty, setQuoteQty] = useState<Record<string, string>>({})
  const [quoteResult, setQuoteResult] = useState<Record<string, string>>({})
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({})
  const [rejectErrors, setRejectErrors] = useState<Record<string, string>>({})
  const [form, setForm] = useState({
    productId: "",
    materialCode: "",
    unitPrice: "",
    minQuantity: "",
    maxQuantity: "",
    variantId: "",
    sizeCode: "",
  })
  const [formError, setFormError] = useState<string | null>(null)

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
    try {
      const [prods, rateCards] = await Promise.all([
        adminProductsApi.listCatalogProducts(),
        adminProductsApi.listRateCards(),
      ])
      setProducts(prods)
      setCards(rateCards.data ?? [])
    } catch (err) {
      setError(describeError(err))
    } finally {
      setLoading(false)
    }
  }, [describeError])

  useEffect(() => {
    if (user?.role === "ADMIN") void load()
  }, [user, load])

  const run = async (key: string, fn: () => Promise<string | void>) => {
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

  const onPublish = (p: AdminCatalogProduct) =>
    run(`publish-${p.id}`, async () => {
      const res = await adminProductsApi.publish(p.id)
      const warnings: string[] = (res as { warnings?: string[] }).warnings ?? []
      return warnings.length
        ? `${s.publishedOk} ${s.warnings}: ${warnings.join("; ")}`
        : s.publishedOk
    })

  const onUnpublish = (p: AdminCatalogProduct) =>
    run(`unpublish-${p.id}`, async () => {
      await adminProductsApi.unpublish(p.id)
      return s.unpublishedOk
    })

  const onQuoteCheck = async (p: AdminCatalogProduct) => {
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
          [p.id]: `${s.quotePriced}: ${unit ?? "—"} ${data.material?.currency ?? p.currency ?? "EGP"} / ${s.unit} · ${s.total} ${total ?? "—"}`,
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
    setFormError(null)
    const unitPrice = Number(form.unitPrice)
    const min = form.minQuantity.trim() === "" ? null : Number(form.minQuantity)
    const max = form.maxQuantity.trim() === "" ? null : Number(form.maxQuantity)
    if (!form.productId) return setFormError(s.errProduct)
    if (!form.materialCode.trim()) return setFormError(s.errMaterial)
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) return setFormError(s.errUnitPrice)
    const badQty = (v: number | null) =>
      v !== null && (!Number.isInteger(v) || v < 1)
    if (badQty(min) || badQty(max) || (min !== null && max !== null && min > max)) {
      return setFormError(s.errRange)
    }
    await run("create-card", async () => {
      await adminProductsApi.createRateCard({
        productId: form.productId,
        materialCode: form.materialCode.trim(),
        unitPrice,
        minQuantity: min,
        maxQuantity: max,
        variantId: form.variantId.trim() || null,
        sizeCode: form.sizeCode.trim() || null,
      })
      setForm((f) => ({ ...f, unitPrice: "", minQuantity: "", maxQuantity: "" }))
      return s.createdOk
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

  return (
    <main dir={isRTL ? "rtl" : "ltr"} className="space-y-6 p-6" style={{ color: NAVY }}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{s.title}</h1>
          <p className="mt-1 max-w-3xl text-sm">{s.subtitle}</p>
        </div>
        <Button
          variant="outline"
          style={{ borderColor: GREEN, color: DARK_GREEN }}
          onClick={() => void load()}
          disabled={loading}
        >
          {s.refresh}
        </Button>
      </div>

      <div
        className="rounded-md border p-3 text-sm"
        style={{ backgroundColor: MINT, borderColor: BORDER, color: DARK_GREEN }}
      >
        {s.noCreateEdit}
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

      {/* Products */}
      <Card style={{ borderColor: BORDER }}>
        <CardHeader>
          <CardTitle>{s.products}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {loading && <p className="text-sm">{s.loading}</p>}
          {!loading && products.length === 0 && <p className="text-sm">{s.noProducts}</p>}
          {products.map((p) => (
            <div key={p.id} className="rounded-md border p-4" style={{ borderColor: BORDER }}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{p.name}</span>
                <span className="text-xs opacity-70" dir="ltr">{p.slug}</span>
                {statusBadge(p.status)}
                <Badge variant="outline" style={{ borderColor: BORDER, color: NAVY }}>
                  {s.isActive}:{" "}
                  {p.isActive === undefined
                    ? s.notExposed
                    : p.isActive
                      ? s.active
                      : s.inactive}
                </Badge>
                {p.catalogPreview && (
                  <Badge variant="outline" style={{ borderColor: BORDER, color: NAVY }}>
                    {s.preview}
                  </Badge>
                )}
                {p.previewOnly && (
                  <Badge variant="outline" style={{ borderColor: BORDER, color: NAVY }}>
                    {s.previewOnly}
                  </Badge>
                )}
              </div>
              <p className="mt-2 text-sm">
                {s.moq}: {p.moq} ·{" "}
                {p.priceFrom != null
                  ? `${s.priceFrom} ${p.priceFrom} ${p.currency}`
                  : s.priceOnRequest}
              </p>
              <div className="mt-3 flex flex-wrap items-end gap-2">
                {p.status === "published" ? (
                  <Button
                    variant="outline"
                    style={{ borderColor: NAVY, color: NAVY }}
                    disabled={busy !== null}
                    onClick={() => void onUnpublish(p)}
                  >
                    {busy === `unpublish-${p.id}` ? s.loading : s.unpublish}
                  </Button>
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
          ))}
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
                value={form.productId}
                onChange={(e) => setForm((f) => ({ ...f, productId: e.target.value }))}
              >
                <option value="">{s.selectProduct}</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.status})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="rc-material">{s.material}</Label>
              <Input
                id="rc-material"
                placeholder={s.materialPh}
                value={form.materialCode}
                onChange={(e) => setForm((f) => ({ ...f, materialCode: e.target.value }))}
              />
            </div>
            <div>
              <Label htmlFor="rc-price">{s.unitPrice}</Label>
              <Input
                id="rc-price"
                type="number"
                min="0"
                step="any"
                value={form.unitPrice}
                onChange={(e) => setForm((f) => ({ ...f, unitPrice: e.target.value }))}
              />
            </div>
            <div>
              <Label htmlFor="rc-min">{s.minQty}</Label>
              <Input
                id="rc-min"
                type="number"
                min="1"
                step="1"
                value={form.minQuantity}
                onChange={(e) => setForm((f) => ({ ...f, minQuantity: e.target.value }))}
              />
            </div>
            <div>
              <Label htmlFor="rc-max">{s.maxQty}</Label>
              <Input
                id="rc-max"
                type="number"
                min="1"
                step="1"
                value={form.maxQuantity}
                onChange={(e) => setForm((f) => ({ ...f, maxQuantity: e.target.value }))}
              />
            </div>
            <div>
              <Label htmlFor="rc-variant">{s.variantId}</Label>
              <Input
                id="rc-variant"
                value={form.variantId}
                onChange={(e) => setForm((f) => ({ ...f, variantId: e.target.value }))}
              />
            </div>
            <div>
              <Label htmlFor="rc-size">{s.sizeCode}</Label>
              <Input
                id="rc-size"
                value={form.sizeCode}
                onChange={(e) => setForm((f) => ({ ...f, sizeCode: e.target.value }))}
              />
            </div>
          </div>
          {formError && (
            <p className="mt-3 text-sm text-red-700" role="alert">{formError}</p>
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
                  {statusBadge(card.status)}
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
                          style={{ borderColor: "#B42318", color: "#B42318" }}
                          disabled={busy !== null}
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
