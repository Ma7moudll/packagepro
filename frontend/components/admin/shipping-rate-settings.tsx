"use client"

// Batch T209m — the admin shipping-rate setting block, mounted
// on the finance page next to the VAT setting. The rates are
// set here and nowhere else: until an admin saves, the backend
// returns the built-in fallback rates and the block says so
// (ratesSourceText) — the admin can always tell "built-in
// defaults" from "your saved rates". Saving asks for a
// confirmation showing the old and new rate tables; validation
// mirrors the backend's rules and a backend refusal is
// rendered verbatim. Bilingual via the admin pages' pattern;
// Arabic strings are suggestions, not native-reviewed.

import { useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Loader2 } from "lucide-react"
import { useLanguage } from "@/providers/language-provider"
import { shippingRateSettingsApi } from "@/lib/api/shipping-rate-settings"
import {
  bandRangeLabel,
  describeRates,
  ratesSourceText,
  validateRatesDraft,
  type RatesDraftError,
  type ShippingRateConfig,
  type ShippingRateSettingView,
} from "@/lib/admin/shipping-rate-settings"

interface BandDraft {
  maxText: string
  priceText: string
}

const draftFromView = (view: ShippingRateSettingView) => ({
  bands: view.bands.map((band) => ({
    maxText: band.maxWeightKg === null ? "" : String(band.maxWeightKg),
    priceText: String(band.priceEgp),
  })),
  divisorText: String(view.dimensionalDivisor),
  thresholdText: String(view.surchargeThresholdKg),
  perKgText: String(view.surchargePerKgEgp),
})

const parseField = (text: string) => {
  const trimmed = text.trim()
  return trimmed === "" ? Number.NaN : Number(trimmed)
}

export function ShippingRateSettings() {
  const { language } = useLanguage()
  const t = (en: string, ar: string) => (language === "ar" ? ar : en)
  const [current, setCurrent] = useState<ShippingRateSettingView | null>(null)
  const [bands, setBands] = useState<BandDraft[]>([])
  const [divisorText, setDivisorText] = useState("")
  const [thresholdText, setThresholdText] = useState("")
  const [perKgText, setPerKgText] = useState("")
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [savedNote, setSavedNote] = useState(false)

  const applyView = (view: ShippingRateSettingView) => {
    setCurrent(view)
    const draft = draftFromView(view)
    setBands(draft.bands)
    setDivisorText(draft.divisorText)
    setThresholdText(draft.thresholdText)
    setPerKgText(draft.perKgText)
  }

  useEffect(() => {
    let cancelled = false
    shippingRateSettingsApi
      .get()
      .then((res) => {
        if (cancelled || !res.data) return
        applyView(res.data)
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const draftConfig: ShippingRateConfig = {
    bands: bands.map((band, index) => ({
      maxWeightKg: index === bands.length - 1 ? null : parseField(band.maxText),
      priceEgp: parseField(band.priceText),
    })),
    dimensionalDivisor: parseField(divisorText),
    surchargeThresholdKg: parseField(thresholdText),
    surchargePerKgEgp: parseField(perKgText),
  }
  const validation = validateRatesDraft(draftConfig)
  const draftError: RatesDraftError | null = validation.ok ? null : validation.error
  const draftErrorText = (error: RatesDraftError) =>
    ({
      "bands-empty": t("Add at least one rate band.", "أضف شريحة أسعار واحدة على الأقل."),
      "bands-too-many": t("At most 20 rate bands.", "20 شريحة أسعار كحد أقصى."),
      "price-invalid": t("Every band price must be a number, 0 or more.", "يجب أن يكون سعر كل شريحة رقمًا، صفرًا أو أكثر."),
      "price-precision": t("Band prices may have at most 2 decimal places.", "يمكن أن تحتوي أسعار الشرائح على منزلتين عشريتين كحد أقصى."),
      "open-ended-position": t("Only the last band may be open-ended.", "يمكن أن تكون الشريحة الأخيرة فقط مفتوحة النهاية."),
      "last-band-open": t("The last band must be open-ended, so every weight is priced.", "يجب أن تكون الشريحة الأخيرة مفتوحة النهاية، حتى يُسعّر كل وزن."),
      "band-max-invalid": t("Every band limit must be a positive number of kg.", "يجب أن يكون حد كل شريحة رقمًا موجبًا بالكيلوجرام."),
      "band-max-precision": t("Band limits may have at most 2 decimal places.", "يمكن أن تحتوي حدود الشرائح على منزلتين عشريتين كحد أقصى."),
      "bands-ascending": t("Band limits must be strictly ascending.", "يجب أن تكون حدود الشرائح تصاعدية تمامًا."),
      "divisor-invalid": t("The dimensional divisor must be a positive number.", "يجب أن يكون قاسم الوزن الحجمي رقمًا موجبًا."),
      "divisor-precision": t("The dimensional divisor may have at most 2 decimal places.", "يمكن أن يحتوي قاسم الوزن الحجمي على منزلتين عشريتين كحد أقصى."),
      "threshold-invalid": t("The surcharge threshold must be a number, 0 or more.", "يجب أن تكون عتبة الزيادة رقمًا، صفرًا أو أكثر."),
      "threshold-precision": t("The surcharge threshold may have at most 2 decimal places.", "يمكن أن تحتوي عتبة الزيادة على منزلتين عشريتين كحد أقصى."),
      "per-kg-invalid": t("The surcharge per kg must be a number, 0 or more.", "يجب أن تكون الزيادة لكل كيلوجرام رقمًا، صفرًا أو أكثر."),
      "per-kg-precision": t("The surcharge per kg may have at most 2 decimal places.", "يمكن أن تحتوي الزيادة لكل كيلوجرام على منزلتين عشريتين كحد أقصى."),
    })[error]

  const setBand = (index: number, patch: Partial<BandDraft>) => {
    setBands((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)))
    setSavedNote(false)
  }

  const save = async () => {
    if (!validation.ok) return
    setSaving(true)
    setSaveError(null)
    try {
      const res = await shippingRateSettingsApi.update(validation.value)
      if (res.data) applyView(res.data)
      setConfirming(false)
      setSavedNote(true)
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t("Shipping rates", "أسعار الشحن")}</CardTitle>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
          </div>
        ) : loadError ? (
          <p className="text-sm text-red-600">{loadError}</p>
        ) : (
          <div className="space-y-4">
            {current && <p className="text-sm text-slate-500">{ratesSourceText(current, language)}</p>}
            <div className="space-y-2">
              {bands.map((band, index) => {
                const isLast = index === bands.length - 1
                const previousMax =
                  index === 0
                    ? null
                    : (() => {
                        const prev = parseField(bands[index - 1].maxText)
                        return Number.isFinite(prev) ? prev : null
                      })()
                const rangeLabel = bandRangeLabel(
                  {
                    maxWeightKg: isLast ? null : parseField(band.maxText) || null,
                    priceEgp: parseField(band.priceText),
                  },
                  previousMax,
                  language,
                )
                return (
                  <div key={index} className="flex flex-wrap items-center gap-2">
                    <span className="w-44 text-sm text-slate-600">{rangeLabel}</span>
                    {!isLast && (
                      <Input
                        value={band.maxText}
                        onChange={(e) => setBand(index, { maxText: e.target.value })}
                        inputMode="decimal"
                        className="w-24"
                        aria-label={t("Band limit in kg", "حد الشريحة بالكيلوجرام")}
                      />
                    )}
                    {isLast && (
                      <span className="w-24 text-sm text-slate-400">
                        {t("No limit", "بلا حد")}
                      </span>
                    )}
                    <Input
                      value={band.priceText}
                      onChange={(e) => setBand(index, { priceText: e.target.value })}
                      inputMode="decimal"
                      className="w-28"
                      aria-label={t("Band price in EGP", "سعر الشريحة بالجنيه")}
                    />
                    <span className="text-sm text-slate-500">{t("EGP", "جنيه")}</span>
                    {!isLast && bands.length > 1 && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setBands((rows) => rows.filter((_, i) => i !== index))
                          setSavedNote(false)
                        }}
                      >
                        {t("Remove", "حذف")}
                      </Button>
                    )}
                  </div>
                )
              })}
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setBands((rows) => [
                  ...rows.slice(0, -1),
                  { maxText: "", priceText: "" },
                  rows[rows.length - 1],
                ])
                setSavedNote(false)
              }}
            >
              {t("Add band", "إضافة شريحة")}
            </Button>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="space-y-1">
                <span className="text-sm text-slate-600">
                  {t("Dimensional divisor", "قاسم الوزن الحجمي")}
                </span>
                <Input
                  value={divisorText}
                  onChange={(e) => {
                    setDivisorText(e.target.value)
                    setSavedNote(false)
                  }}
                  inputMode="decimal"
                />
              </label>
              <label className="space-y-1">
                <span className="text-sm text-slate-600">
                  {t("Surcharge above (kg)", "الزيادة فوق (كجم)")}
                </span>
                <Input
                  value={thresholdText}
                  onChange={(e) => {
                    setThresholdText(e.target.value)
                    setSavedNote(false)
                  }}
                  inputMode="decimal"
                />
              </label>
              <label className="space-y-1">
                <span className="text-sm text-slate-600">
                  {t("Surcharge per kg (EGP)", "الزيادة لكل كجم (جنيه)")}
                </span>
                <Input
                  value={perKgText}
                  onChange={(e) => {
                    setPerKgText(e.target.value)
                    setSavedNote(false)
                  }}
                  inputMode="decimal"
                />
              </label>
            </div>
            {draftError && <p className="text-sm text-red-600">{draftErrorText(draftError)}</p>}
            <div className="flex items-center gap-3">
              <Button
                onClick={() => {
                  setSaveError(null)
                  setConfirming(true)
                }}
                disabled={!validation.ok}
              >
                {t("Save", "حفظ")}
              </Button>
              {savedNote && (
                <span className="text-sm text-emerald-600">{t("Saved.", "تم الحفظ.")}</span>
              )}
            </div>
          </div>
        )}
      </CardContent>

      <Dialog open={confirming} onOpenChange={(open) => !open && setConfirming(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Change the shipping rates?", "تغيير أسعار الشحن؟")}</DialogTitle>
            <DialogDescription>
              {t(
                "New quotes, carts and orders will use the new rates. Existing orders keep the shipping they were created with.",
                "ستستخدم الأسعار والسلال والطلبات الجديدة الأسعار الجديدة. تحتفظ الطلبات الحالية بالشحن الذي أُنشئت به.",
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 text-sm">
            <div>
              <span className="text-slate-600">{t("Current", "الحالي")}</span>
              <p>{current ? describeRates(current, language) : ""}</p>
              {current && (
                <p className="text-xs text-slate-500">{ratesSourceText(current, language)}</p>
              )}
            </div>
            <div>
              <span className="text-slate-600">{t("New", "الجديد")}</span>
              <p>{validation.ok ? describeRates(validation.value, language) : ""}</p>
            </div>
            {saveError && <p className="text-red-600">{saveError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)} disabled={saving}>
              {t("Cancel", "إلغاء")}
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving ? t("Saving...", "جارٍ الحفظ...") : t("Save", "حفظ")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
