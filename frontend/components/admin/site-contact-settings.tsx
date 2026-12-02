"use client"

// Batch T101 — the admin site-contact block, mounted on
// the finance page under the bank-transfer details. The
// business user's decision: the footer's phone, email
// and address are edited here; nothing real is hardcoded
// — the values below arrive from the backend setting,
// and while a field is unsaved the footer shows the
// current placeholder for it. A backend refusal is shown
// via refusalText (T97), the admin-surface rule.
// Bilingual via the admin pattern; Arabic strings are
// suggestions, not native-reviewed.

import { useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Loader2 } from "lucide-react"
import { useLanguage } from "@/providers/language-provider"
import { siteContactSettingsApi } from "@/lib/api/site-contact-settings"
import { validateContactDraft, type SiteContact } from "@/lib/site-contact"
import { refusalText } from "@/lib/admin/pending-transfers"

const EMPTY: SiteContact = { phone: null, email: null, addressEn: null, addressAr: null }

export function SiteContactSettings() {
  const { language } = useLanguage()
  const t = (en: string, ar: string) => (language === "ar" ? ar : en)
  const [current, setCurrent] = useState<SiteContact>(EMPTY)
  const [draft, setDraft] = useState({ phone: "", email: "", addressEn: "", addressAr: "" })
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [savedNote, setSavedNote] = useState(false)

  useEffect(() => {
    let cancelled = false
    siteContactSettingsApi
      .get()
      .then((res) => {
        if (cancelled || !res.data) return
        setCurrent(res.data.saved)
        setDraft({
          phone: res.data.saved.phone ?? "",
          email: res.data.saved.email ?? "",
          addressEn: res.data.saved.addressEn ?? "",
          addressAr: res.data.saved.addressAr ?? "",
        })
      })
      .catch((err) => {
        if (!cancelled) setLoadError(refusalText(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const draftCheck = validateContactDraft(draft)
  const anySaved = current.phone || current.email || current.addressEn || current.addressAr

  const save = async () => {
    setSaving(true)
    setSaveError(null)
    try {
      const res = await siteContactSettingsApi.update(draft)
      if (res.data) {
        setCurrent(res.data.saved)
        setSavedNote(true)
      }
    } catch (err) {
      setSaveError(refusalText(err))
    } finally {
      setSaving(false)
    }
  }

  const field = (
    label: string,
    key: keyof typeof draft,
    placeholder: string,
    dir?: "ltr",
  ) => (
    <div className="space-y-1">
      <span className="text-sm text-slate-600">{label}</span>
      <Input
        value={draft[key]}
        dir={dir}
        placeholder={placeholder}
        aria-label={label}
        onChange={(e) => {
          setDraft({ ...draft, [key]: e.target.value })
          setSavedNote(false)
        }}
      />
    </div>
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t("Footer contact details", "بيانات التواصل في التذييل")}</CardTitle>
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
            <p className="text-sm text-slate-500">
              {anySaved
                ? t("Saved here — the footer shows these values.", "محفوظة هنا — يعرض التذييل هذه القيم.")
                : t("Nothing saved yet — the footer shows the placeholder contact block.", "لا شيء محفوظ بعد — يعرض التذييل بيانات التواصل الافتراضية.")}
            </p>
            {field(t("Phone", "الهاتف"), "phone", "+20 ...", "ltr")}
            {field(t("Email", "البريد الإلكتروني"), "email", "name@example.com", "ltr")}
            {field(t("Address (English)", "العنوان (بالإنجليزية)"), "addressEn", "Street, City")}
            {field(t("Address (Arabic)", "العنوان (بالعربية)"), "addressAr", "الشارع، المدينة")}
            <p className="text-xs text-slate-400">
              {t(
                "Clearing a field brings back its placeholder in the footer. The phone number always displays left-to-right.",
                "مسح أي حقل يعيد عرض قيمته الافتراضية في التذييل. يظهر رقم الهاتف دائمًا من اليسار إلى اليمين.",
              )}
            </p>
            {!draftCheck.ok && (
              <p className="text-sm text-red-600">
                {draftCheck.error === "phone"
                  ? t("That phone number is not valid (5–32 characters: digits, spaces, + ( ) - .).", "رقم الهاتف غير صالح (5–32 حرفًا: أرقام ومسافات و + ( ) - .).")
                  : draftCheck.error === "email"
                    ? t("That email address is not valid.", "البريد الإلكتروني غير صالح.")
                    : t("An address may be at most 300 characters.", "يمكن أن يصل العنوان إلى 300 حرف كحد أقصى.")}
              </p>
            )}
            {saveError && <p className="text-sm text-red-600">{saveError}</p>}
            <div className="flex items-center gap-3">
              <Button onClick={save} disabled={!draftCheck.ok || saving}>
                {saving ? t("Saving...", "جارٍ الحفظ...") : t("Save", "حفظ")}
              </Button>
              {savedNote && <span className="text-sm text-emerald-600">{t("Saved.", "تم الحفظ.")}</span>}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
