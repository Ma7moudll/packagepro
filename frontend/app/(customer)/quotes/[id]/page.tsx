"use client"

import { useCallback, useEffect, useState } from "react"
import { useParams, useRouter } from "next/navigation"
import Link from "next/link"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Loader2, ArrowLeft, CheckCircle2, XCircle } from "lucide-react"
import { useLanguage } from "@/providers/language-provider"
import { useAuth } from "@/providers/auth-provider"
import { formatDate } from "@/lib/utils"
import { formatMoney } from "@/lib/money"
import { quotesApi, type QuoteRequestCustomerView } from "@/lib/api/quotes"
import { customerCanRespond, quoteStatusLabel, requestStatusLabel } from "@/lib/quotes/lifecycle"
import { ApiClientError } from "@/lib/api/client"

// Batch T211m — roadmap step 2 (G7): one quote request and, once
// issued, its quote. The customer responds to the ONE composed
// price: accepting records the acceptance (converting it into
// an order is roadmap step 4 — the copy below says exactly
// that, so nothing here implies an order exists). An expired
// quote can no longer be answered; the server has the final
// word and its refusal is shown verbatim. Arabic strings are
// suggestions for Mahmoud's review.
export default function QuoteRequestDetailPage() {
  const { language } = useLanguage()
  const router = useRouter()
  const params = useParams<{ id: string }>()
  const { user, isLoading: authLoading } = useAuth()
  const [request, setRequest] = useState<QuoteRequestCustomerView | null>(null)
  const [loading, setLoading] = useState(true)
  const [acting, setActing] = useState<"accept" | "decline" | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const t = (en: string, ar: string) => (language === "ar" ? ar : en)

  const load = useCallback(async () => {
    try {
      const res = await quotesApi.getMine(params.id)
      if (res.success && res.data) setRequest(res.data)
    } catch (error: any) {
      if (error?.status === 401) {
        router.push(`/login?redirect=/quotes/${params.id}`)
        return
      }
      console.error("Error loading quote request:", error)
    } finally {
      setLoading(false)
    }
  }, [params.id, router])

  useEffect(() => {
    if (!authLoading && !user) {
      router.push(`/login?redirect=/quotes/${params.id}`)
      return
    }
    if (user) void load()
  }, [user, authLoading, router, load, params.id])

  const respond = async (decision: "accept" | "decline") => {
    setActing(decision)
    setActionError(null)
    try {
      const res = decision === "accept" ? await quotesApi.accept(params.id) : await quotesApi.decline(params.id)
      if (res.success && res.data) setRequest(res.data)
    } catch (error) {
      setActionError(
        error instanceof ApiClientError
          ? error.message
          : t("The response could not be recorded. Try again.", "تعذّر تسجيل الرد. حاول مرة أخرى."),
      )
      void load()
    } finally {
      setActing(null)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-8 w-8 animate-spin text-slate-400" />
      </div>
    )
  }

  if (!request) {
    return (
      <div className="container mx-auto px-4 py-8">
        <p className="text-slate-600">{t("This quote request could not be found.", "تعذّر العثور على طلب عرض السعر هذا.")}</p>
        <Link href="/quotes" className="mt-3 inline-block text-sm font-medium underline underline-offset-2">
          {t("Back to quote requests", "عودة إلى طلبات عروض السعر")}
        </Link>
      </div>
    )
  }

  const quote = request.quote
  const canRespond = customerCanRespond(request.status, quote?.status)

  return (
    <div className="container mx-auto max-w-3xl px-4 py-8">
      <Link href="/quotes" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" />
        {t("Quote requests", "طلبات عروض السعر")}
      </Link>

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{request.productSlug ?? t("Custom configuration", "مواصفات مخصصة")}</h1>
        <Badge variant="secondary">{requestStatusLabel(request.status, language)}</Badge>
      </div>

      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="text-base">{t("Configuration", "المواصفات")}</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-slate-500">{t("Quantity", "الكمية")}</dt>
            <dd>{request.quantity}</dd>
            <dt className="text-slate-500">{t("Requested", "تاريخ الطلب")}</dt>
            <dd>{formatDate(request.createdAt, language)}</dd>
            {request.note && (
              <>
                <dt className="text-slate-500">{t("Your note", "ملاحظتك")}</dt>
                <dd>{request.note}</dd>
              </>
            )}
          </dl>
          <pre className="mt-4 max-h-64 overflow-auto rounded bg-slate-50 p-3 text-xs" dir="ltr">
            {JSON.stringify(request.configuration, null, 2)}
          </pre>
        </CardContent>
      </Card>

      {quote ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("Your quote", "عرض السعر الخاص بك")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-baseline justify-between">
              <span className="text-sm text-slate-500">{t("Total price", "السعر الإجمالي")}</span>
              <span className="text-2xl font-bold">{formatMoney(quote.totalPrice, quote.currency)}</span>
            </div>
            <div className="flex items-baseline justify-between text-sm">
              <span className="text-slate-500">{t("Unit price", "سعر الوحدة")}</span>
              <span>{formatMoney(quote.unitPrice, quote.currency)}</span>
            </div>
            <div className="flex items-baseline justify-between text-sm">
              <span className="text-slate-500">{t("Valid until", "صالح حتى")}</span>
              <span>{formatDate(quote.validUntil, language)}</span>
            </div>
            {quote.paymentTerms && (
              <>
                <div className="flex items-baseline justify-between text-sm">
                  <span className="text-slate-500">{t("Deposit required", "العربون المطلوب")}</span>
                  <span className="font-medium">{formatMoney(quote.paymentTerms.depositRequired, quote.paymentTerms.currency)}</span>
                </div>
                <div className="flex items-baseline justify-between text-sm">
                  <span className="text-slate-500">{t("Deposit basis", "أساس العربون")}</span>
                  <span>
                    {quote.paymentTerms.depositBasis === "percent_of_total"
                      ? t(
                          `${quote.paymentTerms.depositPercent !== null ? quote.paymentTerms.depositPercent * 100 : ""}% of the total price`,
                          `${quote.paymentTerms.depositPercent !== null ? quote.paymentTerms.depositPercent * 100 : ""}% من السعر الإجمالي`,
                        )
                      : t("Fixed amount", "مبلغ ثابت")}
                  </span>
                </div>
                {quote.paymentTerms.note && (
                  <div className="flex items-baseline justify-between text-sm">
                    <span className="text-slate-500">{t("Payment terms note", "ملاحظة شروط الدفع")}</span>
                    <span>{quote.paymentTerms.note}</span>
                  </div>
                )}
              </>
            )}
            <div className="flex items-baseline justify-between text-sm">
              <span className="text-slate-500">{t("Quote status", "حالة عرض السعر")}</span>
              <Badge variant="secondary">{quoteStatusLabel(quote.status, language)}</Badge>
            </div>

            {canRespond && (
              <div className="space-y-3 border-t pt-4">
                <p className="text-sm text-slate-600">
                  {t(
                    "Accepting records your acceptance of this price. It does not place an order yet — we confirm the next step with you.",
                    "القبول يسجّل موافقتك على هذا السعر. لا ينشئ طلبًا بعد — نؤكد الخطوة التالية معك.",
                  )}
                </p>
                <div className="flex gap-2">
                  <Button onClick={() => void respond("accept")} disabled={acting !== null} className="bg-emerald-600 hover:bg-emerald-700">
                    {acting === "accept" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
                    {t("Accept quote", "قبول عرض السعر")}
                  </Button>
                  <Button onClick={() => void respond("decline")} disabled={acting !== null} variant="outline">
                    {acting === "decline" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <XCircle className="mr-2 h-4 w-4" />}
                    {t("Decline", "رفض")}
                  </Button>
                </div>
              </div>
            )}
            {request.status === "EXPIRED" && (
              <p role="status" className="border-t pt-4 text-sm text-amber-700">
                {t(
                  "This quote has expired. Send a new request from the editor if you still need this configuration.",
                  "انتهت صلاحية عرض السعر هذا. أرسل طلبًا جديدًا من المحرر إذا كنت ما زلت تحتاج هذه المواصفات.",
                )}
              </p>
            )}
            {actionError && (
              <p role="alert" className="text-sm text-red-600">
                {actionError}
              </p>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="py-6 text-sm text-slate-600">
            {t(
              "No quote has been issued for this request yet. We review the configuration and send one quote when it is ready.",
              "لم يُصدر عرض سعر لهذا الطلب بعد. نراجع المواصفات ونرسل عرض سعر واحدًا عندما يكون جاهزًا.",
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
