"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { FileText, Loader2, CheckCircle2 } from "lucide-react"
import { useLanguage } from "@/providers/language-provider"
import { useAuth } from "@/providers/auth-provider"
import { quotesApi, type CreateQuoteRequestBody } from "@/lib/api/quotes"
import { ApiClientError } from "@/lib/api/client"

// Batch T211m — roadmap step 2 (G1): the way out of a
// QUOTE_REQUIRED state. Where the editor or the cart handoff
// refuses a configuration, this action offers the managed-
// sourcing path with the configuration carried over — the
// snapshot is built by the caller from the live state, so the
// customer never re-types it and no preset is substituted. No
// price is shown or implied here: the request goes to review,
// and the customer receives ONE composed quote (or none).
// Arabic strings are suggestions for Mahmoud's review.
export function RequestQuoteAction({
  buildBody,
}: {
  buildBody: () => CreateQuoteRequestBody | null
}) {
  const { language } = useLanguage()
  const { user } = useAuth()
  const router = useRouter()
  const [phase, setPhase] = useState<"idle" | "sending" | "sent" | "error">("idle")
  const [errorText, setErrorText] = useState<string | null>(null)

  const t = (en: string, ar: string) => (language === "ar" ? ar : en)

  if (!user) {
    const redirect =
      typeof window !== "undefined"
        ? encodeURIComponent(`${window.location.pathname}${window.location.search}`)
        : "%2Feditor"
    return (
      <div className="space-y-2" data-testid="request-quote-signin">
        <p className="text-sm text-slate-600">
          {t(
            "This configuration is priced by quote. Sign in to send it for review — your design stays in the editor on this device.",
            "هذه المواصفات تُسعَّر بعرض سعر. سجّل الدخول لإرسالها للمراجعة — تصميمك يبقى في المحرر على هذا الجهاز.",
          )}
        </p>
        <Button variant="outline" size="sm" onClick={() => router.push(`/login?redirect=${redirect}`)}>
          <FileText className="h-4 w-4 mr-2" />
          {t("Sign in to request a quote", "سجّل الدخول لطلب عرض سعر")}
        </Button>
      </div>
    )
  }

  const submit = async () => {
    const body = buildBody()
    if (!body) {
      setPhase("error")
      setErrorText(
        t(
          "This configuration could not be captured for a request. Your design is unchanged.",
          "تعذّر التقاط هذه المواصفات في طلب. تصميمك لم يتغير.",
        ),
      )
      return
    }
    setPhase("sending")
    setErrorText(null)
    try {
      await quotesApi.create(body)
      setPhase("sent")
    } catch (error) {
      setPhase("error")
      setErrorText(
        error instanceof ApiClientError
          ? error.message
          : t("The request could not be sent. Try again.", "تعذّر إرسال الطلب. حاول مرة أخرى."),
      )
    }
  }

  if (phase === "sent") {
    return (
      <div className="space-y-2" data-testid="request-quote-sent" role="status">
        <p className="flex items-start gap-2 text-sm text-emerald-700">
          <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
          {t(
            "Request sent. We review the configuration and send one quote — no price is shown until then.",
            "تم إرسال الطلب. نراجع المواصفات ونرسل عرض سعر واحدًا — لا يظهر أي سعر قبل ذلك.",
          )}
        </p>
        <Link href="/quotes" className="text-sm font-medium text-slate-900 underline underline-offset-2">
          {t("Track your quote requests", "تابع طلبات عروض السعر")}
        </Link>
      </div>
    )
  }

  return (
    <div className="space-y-2" data-testid="request-quote-action">
      <Button onClick={submit} disabled={phase === "sending"} size="sm" className="w-full h-auto py-2 whitespace-normal text-center leading-snug bg-slate-900 hover:bg-slate-800">
        {phase === "sending" ? (
          <Loader2 className="h-4 w-4 mr-2 shrink-0 animate-spin" />
        ) : (
          <FileText className="h-4 w-4 mr-2 shrink-0" />
        )}
        {phase === "sending"
          ? t("Sending request…", "جارٍ إرسال الطلب…")
          : t("Request a quote for this configuration", "اطلب عرض سعر لهذه المواصفات")}
      </Button>
      {phase === "error" && errorText && (
        <p role="alert" className="text-sm text-red-600">
          {errorText}
        </p>
      )}
    </div>
  )
}
