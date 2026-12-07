"use client"

// Batch T211m — roadmap step 2 (T205m §5.3.2): the admin side of
// one quote request, opened from the review queue. It shows the
// full configuration the customer submitted (G1), the internal
// notes (admin-only — they never reach the customer), the
// review transition (G3), and the quote composition (G6) with
// issue (G7). The cost lines composed here are entered by the
// admin at this step — supplier response capture is roadmap
// step 3 — and the panel says so. Validation mirrors the
// backend's rules (lib/quotes/lifecycle) and a backend refusal
// is rendered verbatim. Bilingual via the admin pages' pattern;
// Arabic strings are suggestions, not native-reviewed.

import { useCallback, useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import { Loader2, Plus, Trash2, X } from "lucide-react"
import { useLanguage } from "@/providers/language-provider"
import { useToast } from "@/hooks/use-toast"
import { formatMoney } from "@/lib/money"
import {
  adminQuotesApi,
  type QuoteRequestAdminView,
} from "@/lib/api/quotes"
import {
  composeDraftToBody,
  composeDraftTotals,
  quoteStatusLabel,
  validateComposeDraft,
  type ComposeDraft,
  type QuoteLineDraft,
} from "@/lib/quotes/lifecycle"
import { ApiClientError } from "@/lib/api/client"

const emptyLine = (): QuoteLineDraft => ({ label: "", quantity: "", unitCost: "" })

export function QuoteRequestDetail({
  requestId,
  onClose,
  onChanged,
}: {
  requestId: string
  onClose: () => void
  onChanged: () => void
}) {
  const { language } = useLanguage()
  const { toast } = useToast()
  const t = (en: string, ar: string) => (language === "ar" ? ar : en)

  const [request, setRequest] = useState<QuoteRequestAdminView | null>(null)
  const [loading, setLoading] = useState(true)
  const [acting, setActing] = useState<string | null>(null)
  const [notes, setNotes] = useState("")
  const [draft, setDraft] = useState<ComposeDraft>({ lines: [emptyLine()], marginRate: "", validUntil: "", termsBasis: "", termsPercent: "", termsFixedAmount: "", termsNote: "" })

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await adminQuotesApi.get(requestId)
      if (res.success && res.data) {
        setRequest(res.data)
        setNotes(res.data.internalNotes ?? "")
      }
    } catch (err) {
      console.error("Failed to load quote request:", err)
    } finally {
      setLoading(false)
    }
  }, [requestId])

  useEffect(() => {
    void load()
  }, [load])

  const run = async (key: string, action: () => Promise<unknown>, successTitle: string) => {
    setActing(key)
    try {
      await action()
      toast({ title: successTitle })
      await load()
      onChanged()
    } catch (err) {
      toast({
        title: err instanceof ApiClientError ? err.message : t("The action failed", "فشل الإجراء"),
        variant: "destructive",
      })
    } finally {
      setActing(null)
    }
  }

  if (loading) {
    return (
      <Card className="mt-6">
        <CardContent className="flex items-center justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
        </CardContent>
      </Card>
    )
  }
  if (!request) return null

  const draftQuote = request.quotes.find((quote) => quote.status === "DRAFT")
  const totals = composeDraftTotals(draft, request.quantity)
  const draftError = validateComposeDraft(draft)
  const canCompose = request.status === "IN_REVIEW"

  return (
    <Card className="mt-6" data-testid="admin-quote-request-detail">
      <CardHeader className="flex flex-row items-start justify-between">
        <div>
          <CardTitle className="text-base">
            {request.productSlug ?? t("Custom configuration", "مواصفات مخصصة")}
          </CardTitle>
          <p className="mt-1 text-sm text-slate-500">
            {request.customerEmail ?? request.userId} · {t("Quantity", "الكمية")}: {request.quantity}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="secondary">{request.status}</Badge>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label={t("Close", "إغلاق")}>
            <X className="h-4 w-4" />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        <div>
          <h3 className="mb-2 text-sm font-medium">{t("Configuration as submitted", "المواصفات كما أُرسلت")}</h3>
          <pre className="max-h-64 overflow-auto rounded bg-slate-50 p-3 text-xs" dir="ltr">
            {JSON.stringify(request.configuration, null, 2)}
          </pre>
          {request.note && (
            <p className="mt-2 text-sm text-slate-600">
              {t("Customer note", "ملاحظة العميل")}: {request.note}
            </p>
          )}
        </div>

        <div>
          <h3 className="mb-2 text-sm font-medium">{t("Internal notes (never shown to the customer)", "ملاحظات داخلية (لا تظهر للعميل أبدًا)")}</h3>
          <div className="flex items-start gap-2">
            <Textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} className="flex-1" />
            <Button
              size="sm"
              variant="outline"
              disabled={acting !== null}
              onClick={() =>
                void run("notes", () => adminQuotesApi.updateNotes(request.id, notes.trim() ? notes : null), t("Notes saved", "تم حفظ الملاحظات"))
              }
            >
              {acting === "notes" ? <Loader2 className="h-4 w-4 animate-spin" /> : t("Save notes", "حفظ الملاحظات")}
            </Button>
          </div>
        </div>

        {request.status === "REQUESTED" && (
          <Button
            disabled={acting !== null}
            onClick={() => void run("review", () => adminQuotesApi.beginReview(request.id), t("Request in review", "الطلب قيد المراجعة"))}
          >
            {acting === "review" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            {t("Begin review", "بدء المراجعة")}
          </Button>
        )}

        {request.quotes.length > 0 && (
          <div>
            <h3 className="mb-2 text-sm font-medium">{t("Quotes on this request", "عروض السعر على هذا الطلب")}</h3>
            <div className="space-y-2">
              {request.quotes.map((quote) => (
                <div key={quote.id} className="flex flex-wrap items-center gap-3 rounded border p-3 text-sm">
                  <Badge variant="secondary">{quoteStatusLabel(quote.status, language)}</Badge>
                  <span>
                    {t("Total", "الإجمالي")}: <strong>{formatMoney(quote.totalPrice, quote.currency)}</strong>
                  </span>
                  <span className="text-slate-500">
                    {t("Cost", "التكلفة")}: {formatMoney(quote.subtotal, quote.currency)} · {t("Margin", "الهامش")}:{" "}
                    {formatMoney(quote.marginAmount, quote.currency)} ({quote.marginRate})
                  </span>
                  {quote.paymentTerms ? (
                    <span className="text-slate-500">
                      {t("Deposit", "العربون")}: {formatMoney(quote.paymentTerms.depositRequired, quote.paymentTerms.currency)} (
                      {quote.paymentTerms.depositBasis}
                      {quote.paymentTerms.depositPercent !== null ? ` · ${quote.paymentTerms.depositPercent}` : ""})
                      {quote.paymentTermsSetById ? ` · ${t("by", "بواسطة")} ${quote.paymentTermsSetById}` : ""}
                    </span>
                  ) : (
                    <span className="text-amber-700">{t("No payment terms — cannot be issued", "لا شروط دفع — لا يمكن إصداره")}</span>
                  )}
                  {quote.status === "DRAFT" && (
                    <Button
                      size="sm"
                      disabled={acting !== null}
                      onClick={() => void run("issue", () => adminQuotesApi.issue(request.id, quote.id), t("Quote issued", "تم إصدار عرض السعر"))}
                    >
                      {acting === "issue" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                      {t("Issue to customer", "إصدار للعميل")}
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {canCompose && (
          <div>
            <h3 className="mb-1 text-sm font-medium">{t("Compose a quote", "تكوين عرض سعر")}</h3>
            <p className="mb-3 text-xs text-slate-500">
              {t(
                "Cost lines are entered by hand at this step — supplier responses are not captured yet. The customer sees only the composed unit and total price, never the lines or the margin.",
                "بنود التكلفة تُدخل يدويًا في هذه الخطوة — ردود المورّدين لا تُجمع بعد. العميل يرى فقط سعر الوحدة والإجمالي المكوّن، لا البنود ولا الهامش أبدًا.",
              )}
            </p>
            <div className="space-y-2">
              {draft.lines.map((line, index) => (
                <div key={index} className="flex flex-wrap items-center gap-2">
                  <Input
                    placeholder={t("Cost line label", "اسم بند التكلفة")}
                    value={line.label}
                    onChange={(event) =>
                      setDraft((d) => ({ ...d, lines: d.lines.map((l, i) => (i === index ? { ...l, label: event.target.value } : l)) }))
                    }
                    className="min-w-40 flex-1"
                  />
                  <Input
                    placeholder={t("Qty", "الكمية")}
                    inputMode="numeric"
                    value={line.quantity}
                    onChange={(event) =>
                      setDraft((d) => ({ ...d, lines: d.lines.map((l, i) => (i === index ? { ...l, quantity: event.target.value } : l)) }))
                    }
                    className="w-24"
                  />
                  <Input
                    placeholder={t("Unit cost (EGP)", "تكلفة الوحدة (ج.م)")}
                    inputMode="decimal"
                    value={line.unitCost}
                    onChange={(event) =>
                      setDraft((d) => ({ ...d, lines: d.lines.map((l, i) => (i === index ? { ...l, unitCost: event.target.value } : l)) }))
                    }
                    className="w-36"
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={draft.lines.length <= 1}
                    onClick={() => setDraft((d) => ({ ...d, lines: d.lines.filter((_, i) => i !== index) }))}
                    aria-label={t("Remove line", "حذف البند")}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDraft((d) => ({ ...d, lines: [...d.lines, emptyLine()] }))}
              >
                <Plus className="mr-1 h-4 w-4" />
                {t("Add cost line", "إضافة بند تكلفة")}
              </Button>
            </div>
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <label className="text-sm">
                {t("Margin rate (fraction)", "معدل الهامش (كسر)")}
                <Input
                  value={draft.marginRate}
                  onChange={(event) => setDraft((d) => ({ ...d, marginRate: event.target.value }))}
                  placeholder="0.35"
                  className="mt-1 w-32"
                />
              </label>
              <label className="text-sm">
                {t("Deposit basis", "أساس العربون")}
                <select
                  value={draft.termsBasis}
                  onChange={(event) => setDraft((d) => ({ ...d, termsBasis: event.target.value as ComposeDraft["termsBasis"] }))}
                  className="mt-1 block w-44 rounded border px-2 py-2"
                >
                  <option value="">{t("No terms yet (issue will be refused)", "لا شروط بعد (سيُرفض الإصدار)")}</option>
                  <option value="percent_of_total">{t("Percent of total", "نسبة من الإجمالي")}</option>
                  <option value="fixed_amount">{t("Fixed amount", "مبلغ ثابت")}</option>
                </select>
              </label>
              {draft.termsBasis === "percent_of_total" && (
                <label className="text-sm">
                  {t("Deposit percent (%)", "نسبة العربون (%)")}
                  <Input
                    value={draft.termsPercent}
                    onChange={(event) => setDraft((d) => ({ ...d, termsPercent: event.target.value }))}
                    placeholder="50"
                    className="mt-1 w-28"
                  />
                </label>
              )}
              {draft.termsBasis === "fixed_amount" && (
                <label className="text-sm">
                  {t("Deposit amount (EGP)", "مبلغ العربون (ج.م)")}
                  <Input
                    value={draft.termsFixedAmount}
                    onChange={(event) => setDraft((d) => ({ ...d, termsFixedAmount: event.target.value }))}
                    placeholder="1000.00"
                    className="mt-1 w-36"
                  />
                </label>
              )}
              <label className="text-sm">
                {t("Terms note (optional, with a basis)", "ملاحظة الشروط (اختيارية، مع أساس رقمي)")}
                <Input
                  value={draft.termsNote}
                  onChange={(event) => setDraft((d) => ({ ...d, termsNote: event.target.value }))}
                  className="mt-1 w-64"
                />
              </label>
              <label className="text-sm">
                {t("Valid until", "صالح حتى")}
                <Input
                  type="datetime-local"
                  value={draft.validUntil}
                  onChange={(event) => setDraft((d) => ({ ...d, validUntil: event.target.value }))}
                  className="mt-1 w-56"
                />
              </label>
              {totals && (
                <p className="text-sm text-slate-600" data-testid="compose-preview">
                  {t("Preview", "معاينة")}: {t("total", "الإجمالي")} <strong>{formatMoney(totals.totalPrice)}</strong> ·{" "}
                  {t("unit", "الوحدة")} {formatMoney(totals.unitPrice)}
                </p>
              )}
            </div>
            {draftError && draft.lines.some((l) => l.label || l.quantity || l.unitCost) && (
              <p className="mt-2 text-sm text-amber-700">{draftError}</p>
            )}
            <Button
              className="mt-3"
              disabled={acting !== null || draftError !== null}
              onClick={() =>
                void run(
                  "compose",
                  () => adminQuotesApi.compose(request.id, composeDraftToBody(draft)),
                  draftQuote ? t("Draft replaced", "تم استبدال المسودة") : t("Draft composed", "تم تكوين المسودة"),
                )
              }
            >
              {acting === "compose" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {draftQuote ? t("Replace draft quote", "استبدال مسودة عرض السعر") : t("Compose draft quote", "تكوين مسودة عرض السعر")}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
