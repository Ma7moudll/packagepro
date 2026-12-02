"use client"

// Batch T98 — the admin bank-transfer details block,
// mounted on the finance page under the VAT setting.
// The business user's decision: the account details are
// edited here; nothing is hardcoded, and no account
// number, IBAN or holder name exists in the source —
// the text below arrives from the backend setting (or
// its env fallback). Saving asks for a confirmation;
// a backend refusal is shown via refusalText (T97), the
// admin-surface rule. Bilingual via the admin pattern;
// Arabic strings are suggestions, not native-reviewed.

import { useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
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
import { bankTransferSettingsApi } from "@/lib/api/bank-transfer-settings"
import {
  detailsSourceText,
  validateDetailsDraft,
  type BankTransferSettingView,
} from "@/lib/admin/bank-transfer-settings"
import { refusalText } from "@/lib/admin/pending-transfers"

export function BankTransferSettings() {
  const { language } = useLanguage()
  const t = (en: string, ar: string) => (language === "ar" ? ar : en)
  const [current, setCurrent] = useState<BankTransferSettingView | null>(null)
  const [draft, setDraft] = useState("")
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [savedNote, setSavedNote] = useState(false)

  useEffect(() => {
    let cancelled = false
    bankTransferSettingsApi
      .get()
      .then((res) => {
        if (cancelled || !res.data) return
        setCurrent(res.data)
        setDraft(res.data.savedDetails ?? "")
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

  const draftCheck = validateDetailsDraft(draft)

  const save = async () => {
    setSaving(true)
    setSaveError(null)
    try {
      const res = await bankTransferSettingsApi.update({ details: draft })
      if (res.data) {
        setCurrent(res.data)
        setDraft(res.data.savedDetails ?? "")
      }
      setConfirming(false)
      setSavedNote(true)
    } catch (err) {
      setSaveError(refusalText(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">
          {t("Bank transfer details", "بيانات التحويل البنكي")}
        </CardTitle>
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
            {current && (
              <p className={`text-sm ${current.source === "none" ? "text-red-600" : "text-slate-500"}`}>
                {detailsSourceText(current, language)}
              </p>
            )}
            <div className="space-y-1">
              <span className="text-sm text-slate-600">
                {t("Currently shown to customers", "المعروض حاليًا للعملاء")}
              </span>
              {current?.effectiveDetails ? (
                <pre className="whitespace-pre-wrap rounded bg-slate-50 p-3 text-sm">{current.effectiveDetails}</pre>
              ) : (
                <p className="text-sm text-slate-500">
                  {t("Nothing — bank transfer is unavailable.", "لا شيء — التحويل البنكي غير متاح.")}
                </p>
              )}
            </div>
            <div className="space-y-1">
              <span className="text-sm text-slate-600">
                {t("Details text (bank name, account, holder — exactly as customers should see it)", "نص البيانات (اسم البنك والحساب واسم المستفيد — كما يجب أن يراه العملاء تمامًا)")}
              </span>
              <Textarea
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value)
                  setSavedNote(false)
                }}
                rows={4}
                aria-label={t("Bank transfer details text", "نص بيانات التحويل البنكي")}
              />
              <p className="text-xs text-slate-400">
                {t(
                  "Saving an empty text clears the saved value; the server's configured text then applies, and if there is none, bank transfer becomes unavailable.",
                  "حفظ نص فارغ يمسح القيمة المحفوظة؛ يُطبق بعدها النص المُعدّ في الخادم، وإن لم يوجد يصبح التحويل البنكي غير متاح.",
                )}
              </p>
            </div>
            {!draftCheck.ok && (
              <p className="text-sm text-red-600">
                {t("The text may be at most 2000 characters.", "يمكن أن يصل النص إلى 2000 حرف كحد أقصى.")}
              </p>
            )}
            <div className="flex items-center gap-3">
              <Button
                onClick={() => {
                  setSaveError(null)
                  setConfirming(true)
                }}
                disabled={!draftCheck.ok}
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
            <DialogTitle>{t("Change the bank transfer details?", "تغيير بيانات التحويل البنكي؟")}</DialogTitle>
            <DialogDescription>
              {t(
                "New orders will show the new text. Orders already placed keep the instructions they were created with.",
                "ستُظهر الطلبات الجديدة النص الجديد. تحتفظ الطلبات الموضوعة بالفعل بالتعليمات التي أُنشئت بها.",
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 text-sm">
            <span className="text-slate-600">{t("New text", "النص الجديد")}</span>
            {draft.trim() ? (
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded bg-slate-50 p-3">{draft}</pre>
            ) : (
              <p className="text-slate-500">
                {t("(empty — clears the saved value)", "(فارغ — يمسح القيمة المحفوظة)")}
              </p>
            )}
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
