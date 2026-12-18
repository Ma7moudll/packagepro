"use client"

import { useEffect, useMemo, useState } from "react"
import { useParams, useRouter } from "next/navigation"
import Image from "next/image"
import { useQuery } from "@tanstack/react-query"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { catalogApi } from "@/lib/api/catalog"
import { ProductPreviewPanel } from "@/components/preview/ProductPreviewPanel"
import { editorHrefForProduct, previewLabelText } from "@/lib/preview/product-preview"
import { ApiClientError } from "@/lib/api/client"
import { formatMoney } from "@/lib/money"
import { useLanguage } from "@/providers/language-provider"
import {
  catalogText,
  minOrderLine,
  sizeRangeLine,
  totalPcsLabel,
  type CatalogStringKey,
} from "@/lib/catalog/catalog-strings"
import { useCart } from "@/providers/cart-provider"
import { useToast } from "@/hooks/use-toast"
import type {
  CatalogConfig,
  CatalogOption,
  CatalogProductDetail,
  CatalogQuote,
  CatalogQuoteRequest,
  Dimensions,
} from "@shared/types"
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Edit3,
  Leaf,
  Loader2,
  Package,
  Sparkles,
  Truck,
  Info,
  ShieldCheck,
} from "lucide-react"

type Unit = "cm" | "mm" | "inch"

function clampDim(
  value: number,
  min: number,
  max: number,
  fallback: number
): number {
  if (!Number.isFinite(value) || value <= 0) return fallback
  return Math.min(Math.max(value, min), max)
}

function defaultConfig(product: CatalogProductDetail): CatalogConfig {
  const config: CatalogConfig = {}
  for (const option of product.options ?? []) {
    const def = option.values.find((v) => v.isDefault)
    if (def) config[option.key] = def.value
  }
  return config
}

export default function ProductDetailPage() {
  const params = useParams<{ id: string }>()
  const slug = params?.id ?? ""
  const router = useRouter()
  const { addItem } = useCart()
  const { toast } = useToast()
  const { language } = useLanguage()
  const s = (key: CatalogStringKey) => catalogText(key, language)

  const { data, isLoading, isError } = useQuery({
    queryKey: ["catalog", slug],
    queryFn: () => catalogApi.detail(slug).then((res) => res.data),
    enabled: Boolean(slug),
    retry: false,
  })

  const product = data as CatalogProductDetail | undefined
  // Unified catalogue: products without product-specific rates are visible
  // and classifiable but not sold at an invented price.
  const quoteRequired = product?.readiness?.pricing === "quote_required"
  const previewOnly = (product as any)?.previewOnly === true

  const unit: Unit = (product?.sizeUnit as Unit) ?? "cm"
  const minD = (product?.minDimensions ?? { length: 0, width: 0, height: 0 }) as Dimensions
  const maxD = (product?.maxDimensions ?? { length: 1000, width: 1000, height: 1000 }) as Dimensions

  const [quantity, setQuantity] = useState<number>(30)
  const [sizeMode, setSizeMode] = useState<"preset" | "custom">("preset")
  const [sizeIndex, setSizeIndex] = useState<number>(0)
  const [customDims, setCustomDims] = useState({
    length: 0,
    width: 0,
    height: 0,
  })
  const [config, setConfig] = useState<CatalogConfig>({})

  useEffect(() => {
    if (!product) return
    const base = (product.minDimensions ?? { length: 0, width: 0, height: 0 }) as Dimensions
    setQuantity(Math.max(product.moq ?? 30, 30))
    setSizeIndex(0)
    setCustomDims({
      length: (product.defaultDimensions as Dimensions)?.length ?? base.length,
      width: (product.defaultDimensions as Dimensions)?.width ?? base.width,
      height: (product.defaultDimensions as Dimensions)?.height ?? base.height ?? 1,
    })
    setConfig(defaultConfig(product))
    setSizeMode("preset")
  }, [product?.id, product])

  const selectedPreset = product?.baseSizes?.[sizeIndex]

  const dimensions = useMemo<Dimensions>(() => {
    if (sizeMode === "preset" && selectedPreset) {
      return { length: selectedPreset.length, width: selectedPreset.width, height: selectedPreset.height, unit }
    }
    return {
      length: clampDim(customDims.length, minD.length, maxD.length, 10),
      width: clampDim(customDims.width, minD.width, maxD.width, 10),
      height: clampDim(customDims.height, minD.height || 0, maxD.height || Math.max(customDims.height, 1), customDims.height || 1),
      unit,
    }
  }, [sizeMode, selectedPreset, customDims, minD, maxD, unit])

  const sizeVariant = useMemo(() => {
    if (sizeMode !== "preset" || !selectedPreset || !product) return null
    return (
      product.variants.find(
        (v) => v.sizeCode === selectedPreset.code
      ) ?? product.variants.find((v) => v.isDefault) ?? null
    )
  }, [sizeMode, selectedPreset, product])

  const quoteRequest = useMemo<CatalogQuoteRequest | null>(() => {
    if (!product) return null
    const effectiveQty = Math.max(quantity, product.moq)
    return {
      variantId: sizeVariant?.id,
      quantity: effectiveQty,
      dimensions,
      // Preset sizes name their size code so an approved card can match
      // exactly; custom dimensions carry no size code and are quote-only.
      config: sizeMode === "preset" && selectedPreset ? { ...config, size: selectedPreset.code } : config,
      complexity: "simple",
    }
  }, [product, quantity, sizeVariant, dimensions, config])

  const [debounced, setDebounced] = useState<CatalogQuoteRequest | null>(null)
  useEffect(() => {
    setDebounced(null)
    if (!quoteRequest) return
    const t = setTimeout(() => setDebounced(quoteRequest), 350)
    return () => clearTimeout(t)
  }, [quoteRequest])

  const quoteQuery = useQuery({
    queryKey: ["catalog-quote", slug, debounced ? JSON.stringify(debounced) : "pending"],
    queryFn: () =>
      catalogApi.quote(slug, debounced as CatalogQuoteRequest).then((res) => res.data),
    enabled: Boolean(debounced && product && !quoteRequired && !previewOnly),
    retry: false,
  })
  const quote = quoteQuery.data as CatalogQuote | undefined
  const quoteError = quoteQuery.isError ? quoteQuery.error : null
  const priceOnRequest = quoteRequired || (quoteError instanceof ApiClientError && (quoteError.code === "QUOTE_REQUIRED" || quoteError.reason === "QUOTE_REQUIRED"))
  // Verified currency: quote material rate card first, then the product
  // summary's engine-enforced currency.
  const moneyCurrency = quote?.material?.currency ?? product?.currency ?? "EGP"

  const optionValue = (key: string): string | undefined => config[key]

  const handleAddToCart = async () => {
    if (!product || !debounced || !quote) return
    try {
      await addItem({
        productType: product.productType as "box" | "bag" | "label",
        productId: product.id,
        variantId: quote.variant.id ?? undefined,
        sku: quote.variant.sku,
        config,
        quantity: debounced.quantity,
        dimensions: debounced.dimensions!,
        materialCode: optionValue("material"),
        finish: optionValue("finish"),
        name: product.name,
        image: product.thumbnail ?? undefined,
      })
      toast({ title: s("toastAdded"), description: `${quote.quantity} × ${product.name}` })
    } catch (err: any) {
      toast({
        title: s("toastAddFailed"),
        description: err?.message ?? s("toastLoginFallback"),
        variant: "destructive",
      })
    }
  }

  if (isLoading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10">
        <Skeleton className="h-8 w-48" />
        <div className="mt-8 grid gap-8 md:grid-cols-2">
          <Skeleton className="h-[420px] rounded-xl" />
          <Skeleton className="h-[420px] rounded-xl" />
        </div>
      </div>
    )
  }

  if (isError || !product) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col items-center gap-4 px-4 py-24 text-center">
        <Package className="h-10 w-10 text-muted-foreground" />
        <h1 className="text-2xl font-semibold">{s("productNotFound")}</h1>
        <p className="text-muted-foreground">
          {s("productNotFoundText")}
        </p>
        <Button variant="outline" onClick={() => router.push("/products")}>
          <ArrowLeft className="me-2 h-4 w-4 rtl:-scale-x-100" />
          {s("backToProducts")}
        </Button>
      </div>
    )
  }

  const effectiveQty = Math.max(quantity, product.moq)

  return (
    <div className="mx-auto max-w-7xl px-4 pb-28 pt-8 lg:pb-8">
      <button
        onClick={() => router.push("/products")}
        className="mb-6 inline-flex items-center text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="me-1.5 h-4 w-4 rtl:-scale-x-100" />
        {s("backToProducts")}
      </button>

      <div className="grid gap-10 lg:grid-cols-2">
        <div>
          <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-xl border bg-gradient-to-br from-muted to-muted/40">
            {product.thumbnail ? (
              <Image
                src={product.thumbnail}
                alt={product.name}
                fill
                className="object-cover"
              />
            ) : (
              <ProductPreviewPanel
                slug={product.slug}
                name={product.name}
                previewLabel={previewLabelText("preview", language)}
                draftDielineLabel={previewLabelText("draftDieline", language)}
                dielineDeferredLabel={s("dielineInPreparation")}
                placeholderLabel={s("underPreparation")}
              />
            )}
            {product.customisable && !quoteRequired && (
              <Badge className="absolute left-4 top-4 gap-1">
                <Icons.sparkles />
                {s("customisable")}
              </Badge>
            )}
            {/* No Eco badge: no verified eco certifications on file. */}
          </div>

          <div className="mt-6">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              {product.subcategory.name}
            </p>
            <h1 className="mt-1 text-3xl font-bold">{product.name}</h1>
            {product.shortDescription && (
              <p className="mt-2 text-muted-foreground" dir="auto">{product.shortDescription}</p>
            )}
            {product.description && (
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground" dir="auto">
                {product.description}
              </p>
            )}

            <div className="mt-6 grid grid-cols-3 gap-3 text-center">
              <div className="rounded-xl border p-3">
                <p className="text-lg font-bold">{product.moq}</p>
                <p className="text-xs text-muted-foreground">{s("statMoq")}</p>
              </div>
              <div className="rounded-xl border p-3">
                <p className="text-lg font-bold">
                  {quoteRequired ? s("onRequest") : product.priceFrom == null ? "—" : formatMoney(product.priceFrom, moneyCurrency)}
                </p>
                <p className="text-xs text-muted-foreground">{s("statEstFrom")}</p>
              </div>
              <div className="rounded-xl border p-3">
                <p className="text-lg font-bold">{unit}</p>
                <p className="text-xs text-muted-foreground">{s("statSizeUnit")}</p>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap gap-2">
              <Badge variant="secondary" className="gap-1">
                <Icons.truck />
                {s("shippingPerOrder")}
              </Badge>
              <Badge variant="secondary" className="gap-1">
                <Icons.shield />
                {s("madeToOrder")}
              </Badge>

            </div>
          </div>
        </div>

        <div className="lg:pl-4">
          <div className="sticky top-6 space-y-6 rounded-xl border bg-card p-6 shadow-sm">
            <h2 className="text-lg font-semibold">{s("configurePrice")}</h2>

            {!quoteRequired && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
                <p className="font-medium text-amber-700">{s("estimatedPricingTitle")}</p>
                <p className="mt-0.5 text-amber-700">
                  {s("estimatedPricingText")}
                  {product.readiness?.dieline === "deferred" &&
                    s("dielineDeferredSuffix")}
                </p>
              </div>
            )}

            {/* Size */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <Label>{s("sizeLabel")}</Label>
                <div className="flex gap-1">
                  <Button
                    size="sm"
                    variant={sizeMode === "preset" ? "default" : "outline"}
                    onClick={() => setSizeMode("preset")}
                  >
                    {s("sizeStandard")}
                  </Button>
                  <Button
                    size="sm"
                    variant={sizeMode === "custom" ? "default" : "outline"}
                    onClick={() => setSizeMode("custom")}
                  >
                    {s("sizeCustom")}
                  </Button>
                </div>
              </div>

              {!product.minDimensions && !product.defaultDimensions && product.baseSizes.length === 0 && (
              <p className="rounded-md border border-amber-700 bg-amber-50 px-3 py-2 text-sm text-amber-700">
                {language === "ar" ? "الأبعاد غير مهيأة لهذا المنتج" : "Dimensions are not configured for this product"}
              </p>
            )}
            {sizeMode === "preset" && product.baseSizes.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {product.baseSizes.map((s, i) => (
                    <button
                      key={s.code}
                      onClick={() => setSizeIndex(i)}
                      className={`rounded-lg border px-3 py-2 text-sm transition-colors ${
                        i === sizeIndex
                          ? "border-primary bg-primary/10 font-medium text-primary"
                          : "hover:border-primary/40"
                      }`}
                    >
                      {s.name}
                      <span className="ml-2 text-xs text-muted-foreground" dir="ltr">
                        {s.length}×{s.width}×{s.height} {unit}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {(["length", "width", "height"] as const).map((k) => (
                    <div key={k}>
                      <Label className="text-xs capitalize">{s(k === "length" ? "dimLength" : k === "width" ? "dimWidth" : "dimHeight")} ({unit})</Label>
                      <Input
                        type="number"
                        min={minD[k] ?? 1}
                        value={customDims[k] || ""}
                        onChange={(e) =>
                          setCustomDims((d) => ({ ...d, [k]: Number(e.target.value) }))
                        }
                      />
                    </div>
                  ))}
                </div>
              )}
              {sizeMode === "custom" && (
                <p className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">
                  <Icons.info />
                  {sizeRangeLine([minD.length, minD.width, minD.height], [maxD.length, maxD.width, maxD.height], unit, language)}
                </p>
              )}
            </div>

            <Separator />

            {/* Quantity */}
            <div>
              <Label>{s("quantityLabel")}</Label>
              <div className="mt-2 flex items-center gap-3">
                <Input
                  type="number"
                  min={product.moq}
                  value={quantity}
                  onChange={(e) => setQuantity(Number(e.target.value) || 0)}
                  className="w-32"
                />
                <div className="text-sm text-muted-foreground">
                  {effectiveQty !== quantity && (
                    <span className="text-amber-700">
                      {minOrderLine(product.moq, effectiveQty, language)}
                      <br />
                    </span>
                  )}
                  {s("tiersPrefix")}{" "}
                  {product.quantityTiers.length > 0
                    ? product.quantityTiers
                        .map((t) => `${t.minQuantity}+ (−${Math.round((1 - t.factor) * 100)}%)`)
                        .join(", ")
                    : s("tiersFallback")}
                </div>
              </div>
            </div>

            <Separator />

            {/* Options */}
            {product.options.map((option) => (
              <OptionGroup
                key={option.key}
                option={option}
                value={optionValue(option.key) ?? ""}
                onChange={(v) =>
                  setConfig((c) => ({ ...c, [option.key]: v }))
                }
                currency={moneyCurrency}
              />
            ))}

            <Separator />

            {/* Quote */}
            {previewOnly && (<div className="space-y-2 rounded-xl border border-amber-700/50 bg-amber-700/10 p-4"><p className="text-sm font-bold text-amber-700">PREVIEW</p><p className="text-sm text-muted-foreground">{language === "ar" ? "هذا المنتج متاح للمعاينة فقط وغير متاح للطلب حاليًا." : "This product is available for preview only and is not available to order yet."}</p></div>)}
            {!previewOnly && priceOnRequest && (
              <div className="space-y-3 rounded-xl border border-amber-700/50 bg-amber-700/10 p-4">
                <p className="text-sm font-medium text-amber-700">
                  {s("quoteRequiredTitle")}
                </p>
                <p className="text-sm text-muted-foreground">
                  {s("quoteRequiredText")}
                </p>
                <Button
                  className="w-full"
                  size="lg"
                  variant="outline"
                  onClick={() => router.push(`/contact?product=${product.slug}&qty=${effectiveQty}`)}
                >
                  {s("requestAQuote")}
                  <ArrowRight className="ms-2 h-4 w-4 rtl:-scale-x-100" />
                </Button>
              </div>
            )}

            {!previewOnly && !priceOnRequest && (quoteQuery.isLoading || !debounced) && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                {s("calculating")}
              </div>
            )}

            {!previewOnly && quoteError && !priceOnRequest && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
                {quoteError instanceof ApiClientError ? quoteError.message : s("priceErrorFallback")}
              </div>
            )}

            {!previewOnly && quote && (
              <div className="space-y-3">
                <div className="rounded-xl border bg-muted/40 p-4">
                  <div className="flex items-baseline justify-between">
                    <span className="text-sm text-muted-foreground">{s("unitPrice")}</span>
                    <span className="text-2xl font-bold">{formatMoney(quote.unitPrice, moneyCurrency)}</span>
                  </div>
                  <div className="mt-1 flex items-baseline justify-between">
                    <span className="text-sm text-muted-foreground">{totalPcsLabel(effectiveQty, language)}</span>
                    <span className="text-lg font-semibold">{formatMoney(quote.totalPrice, moneyCurrency)}</span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {s("skuLabel")} <span className="font-mono">{quote.variant.sku}</span>
                  </p>
                </div>
              </div>
            )}

            {!previewOnly && !priceOnRequest && (
              <Button
                className="w-full"
                size="lg"
                disabled={!debounced || !quote || !!quoteError}
                onClick={handleAddToCart}
              >
                <Icons.package className="mr-2 h-4 w-4" />
                {s("addToCart")} · {quote ? formatMoney(quote.totalPrice, moneyCurrency) : "…"}
              </Button>
            )}
            {!previewOnly && !priceOnRequest && (<Button
              variant="outline"
              className="w-full"
              onClick={() => router.push(`/contact?product=${product.slug}&qty=${effectiveQty}`)}
            >
              {s("requestAQuote")}
            </Button>)}
            {!previewOnly && (<Button
              variant="outline"
              className="w-full"
              onClick={() =>
                router.push(`/editor?product=${product.slug}&qty=${effectiveQty}`)
              }
            >
              <Icons.edit className="mr-2 h-4 w-4" />
              {s("designInEditor")}
              <ArrowRight className="ml-auto h-4 w-4 rtl:-scale-x-100" />
            </Button>)}
          </div>
        </div>
      </div>

      {/* T202m (c): sticky editor CTA. On lg screens the
          configuration card above is already sticky (top-6) with
          this same action, so the bar is small-screens only —
          there the card stacks below the gallery and scrolls
          away. The page's extra bottom padding (pb-28 below lg)
          lets the last content scroll fully clear of the bar, so
          the bar never covers content. */}
      <div
        className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 py-3 pl-4 pr-20 backdrop-blur lg:hidden"
        style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
        data-sticky-editor-cta
      >
        <div className="mx-auto flex max-w-7xl items-center gap-3">
          <p className="min-w-0 flex-1 truncate text-sm font-medium">{product.name}</p>
          <Button
            size="sm"
            onClick={() => router.push(editorHrefForProduct(product.slug, effectiveQty))}
          >
            <Icons.edit className="mr-2 h-4 w-4" />
            {s("designInEditor")}
          </Button>
        </div>
      </div>
    </div>
  )
}

function Label({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={`text-sm font-medium ${className ?? ""}`}>{children}</div>
}

function OptionGroup({
  option,
  value,
  onChange,
  currency,
}: {
  option: CatalogOption
  value: string
  onChange: (v: string) => void
  currency: string
}) {
  return (
    <div>
      <Label>
        {option.label}
        {option.required && <span className="ml-1 text-destructive">*</span>}
      </Label>
      <div className="mt-2 flex flex-wrap gap-2">
        {option.values.map((v) => {
          const active = v.value === value
          const delta =
            v.priceDelta !== null && v.priceDelta !== undefined && v.priceDelta !== 0
              ? `${v.priceDelta > 0 ? "+" : ""}${formatMoney(v.priceDelta, currency)}`
              : null
          return (
            <button
              key={v.value}
              onClick={() => onChange(v.value)}
              className={`relative rounded-lg border px-3 py-2 text-sm transition-colors ${
                active
                  ? "border-primary bg-primary/10 font-medium text-primary"
                  : "hover:border-primary/40"
              }`}
            >
              {v.label}
              {delta && (
                <span className="ml-1.5 text-xs text-muted-foreground">{delta}</span>
              )}
              {active && (
                <Check className="absolute -right-1.5 -top-1.5 h-4 w-4 rounded-full bg-primary p-0.5 text-primary-foreground" />
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}

const Icons = {
  leaf: Leaf,
  truck: Truck,
  shield: ShieldCheck,
  info: Info,
  sparkles: Sparkles,
  edit: Edit3,
  package: Package,
  check: Check,
}