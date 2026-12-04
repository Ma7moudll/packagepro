"use client"

// Batch T81 — the admin VAT setting block, mounted on the
// finance page under Pending transfers. The user's decision:
// VAT is added on top of prices, switchable, and its rate is
// set here — no rate exists in code. Saving asks for a
// confirmation that shows the old and new values; validation
// mirrors the backend's rules and a backend refusal is
// rendered verbatim. Bilingual via the admin pages' pattern;
// Arabic strings are suggestions, not native-reviewed.

import { useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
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
import { taxSettingsApi } from "@/lib/api/tax-settings"
import {
  describeTaxShipping,
  parseRateInput,
  type RateInputError,
  type TaxSettingView,
} from "@/lib/admin/tax-settings"

export function TaxSettings() {
  const { language } = useLanguage()
  const t = (en: string, ar: string) => (language === "ar" ? ar : en)
  const [current, setCurrent] = useState<TaxSettingView | null>(null)
  const [enabled, setEnabled] = useState(false)
  const [taxShipping, setTaxShipping] = useState(false)
  const [rateText, setRateText] = useState("")
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [savedNote, setSavedNote] = useState(false)

  useEffect(() => {
    let cancelled = false
    taxSettingsApi
      .get()
      .then((res) => {
        if (cancelled || !res.data) return
        setCurrent(res.data)
        setEnabled(res.data.enabled)
        setTaxShipping(res.data.taxShipping ?? false)
        setRateText(String(res.data.ratePercent))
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

  const parsed = parseRateInput(rateText)
  const rateError: RateInputError | null = parsed.ok ? null : parsed.error
  const rateErrorText = (error: RateInputError) =>
    ({
      empty: t("Enter a rate.", "أدخل النسبة."),
      nan: t("The rate must be a number.", "يجب أن تكون النسبة رقمًا."),
      range: t("The rate must be between 0 and 100.", "يجب أن تكون النسبة بين 0 و100."),
      precision: t("The rate may have at most 2 decimal places.", "يمكن أن تحتوي النسبة على منزلتين عشريتين كحد أقصى."),
    })[error]

  const describe = (enabledValue: boolean, rate: number) =>
    enabledValue
      ? t(`VAT on at ${rate}%`, `ضريبة القيمة المضافة مفعّلة بنسبة ${rate}%`)
      : t("VAT off", "ضريبة القيمة المضافة معطّلة")

  const save = async () => {
    if (!parsed.ok) return
    setSaving(true)
    setSaveError(null)
    try {
      const res = await taxSettingsApi.update({ enabled, ratePercent: parsed.value, taxShipping })
      if (res.data) {
        setCurrent(res.data)
        setEnabled(res.data.enabled)
        setTaxShipping(res.data.taxShipping ?? false)
        setRateText(String(res.data.ratePercent))
      }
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
        <CardTitle className="text-lg">{t("VAT setting", "إعداد ضريبة القيمة المضافة")}</CardTitle>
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
            {current?.source === "env-default" && (
              <p className="text-sm text-slate-500">
                {t(
                  "Not configured yet — the environment default applies until you save.",
                  "غير مُعدّ بعد — يُطبق الافتراضي من البيئة حتى تحفظ.",
                )}
              </p>
            )}
            <div className="flex items-center justify-between">
              <span className="text-sm text-slate-600">
                {t("VAT enabled", "تفعيل ضريبة القيمة المضافة")}
              </span>
              <Switch
                checked={enabled}
                onCheckedChange={(value) => {
                  setEnabled(value)
                  setSavedNote(false)
                }}
              />
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-sm text-slate-600">{t("Rate (%)", "النسبة (%)")}</span>
              <Input
                value={rateText}
                onChange={(e) => {
                  setRateText(e.target.value)
                  setSavedNote(false)
                }}
                inputMode="decimal"
                className="w-32"
                aria-label={t("VAT rate in percent", "نسبة ضريبة القيمة المضافة بالمئة")}
              />
            </div>
            <div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-slate-600">
                  {describeTaxShipping(taxShipping, language).label}
                </span>
                <Switch
                  checked={taxShipping}
                  onCheckedChange={(value) => {
                    setTaxShipping(value)
                    setSavedNote(false)
                  }}
                />
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {describeTaxShipping(taxShipping, language).hint}
              </p>
            </div>
            {rateError && <p className="text-sm text-red-600">{rateErrorText(rateError)}</p>}
            <div className="flex items-center gap-3">
              <Button
                onClick={() => {
                  setSaveError(null)
                  setConfirming(true)
                }}
                disabled={!parsed.ok}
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
            <DialogTitle>{t("Change the VAT setting?", "تغيير إعداد ضريبة القيمة المضافة؟")}</DialogTitle>
            <DialogDescription>
              {t(
                "New quotes, carts and orders will use the new setting. Existing orders keep the tax they were created with.",
                "ستستخدم الأسعار والسلال والطلبات الجديدة الإعداد الجديد. تحتفظ الطلبات الحالية بالضريبة التي أُنشئت بها.",
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-600">{t("Current", "الحالي")}</span>
              <span>{current ? describe(current.enabled, current.ratePercent) : ""}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">{t("New", "الجديد")}</span>
              <span>{parsed.ok ? describe(enabled, parsed.value) : ""}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">{describeTaxShipping(taxShipping, language).label}</span>
              <span>
                {current ? (current.taxShipping ? t("On", "مفتوح") : t("Off", "مغلق")) : ""} →{" "}
                {taxShipping ? t("On", "مفتوح") : t("Off", "مغلق")}
              </span>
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
