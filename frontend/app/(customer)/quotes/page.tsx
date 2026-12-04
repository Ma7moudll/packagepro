"use client"

import { useCallback, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { FileText, Loader2 } from "lucide-react"
import { useLanguage } from "@/providers/language-provider"
import { useAuth } from "@/providers/auth-provider"
import { formatDate } from "@/lib/utils"
import { formatMoney } from "@/lib/money"
import { quotesApi, type QuoteRequestCustomerView } from "@/lib/api/quotes"
import { requestStatusLabel } from "@/lib/quotes/lifecycle"

// Batch T211m — roadmap step 2 (G1/G2/G7): the customer's own
// quote requests. Everything on this page comes from the
// customer projection: a request shows its configuration, its
// lifecycle status, and — once a quote is issued — the ONE
// composed price. No cost, margin or internal note exists in
// this data. Arabic strings are suggestions for Mahmoud's
// review.
export default function QuoteRequestsPage() {
  const { language } = useLanguage()
  const router = useRouter()
  const { user, isLoading: authLoading } = useAuth()
  const [requests, setRequests] = useState<QuoteRequestCustomerView[]>([])
  const [loading, setLoading] = useState(true)

  const t = (en: string, ar: string) => (language === "ar" ? ar : en)

  const load = useCallback(async () => {
    try {
      const res = await quotesApi.listMine({ limit: 50 })
      if (res.success && Array.isArray(res.data)) setRequests(res.data)
    } catch (error: any) {
      if (error?.status === 401) {
        router.push("/login?redirect=/quotes")
        return
      }
      console.error("Error loading quote requests:", error)
    } finally {
      setLoading(false)
    }
  }, [router])

  useEffect(() => {
    if (!authLoading && !user) {
      router.push("/login?redirect=/quotes")
      return
    }
    if (user) void load()
  }, [user, authLoading, router, load])

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-8 w-8 animate-spin text-slate-400" />
      </div>
    )
  }

  return (
    <div className="container mx-auto px-4 py-8">
      <h1 className="mb-2 text-2xl font-bold">{t("Quote requests", "طلبات عروض السعر")}</h1>
      <p className="mb-2 text-sm text-slate-600">
        {t("One quote is issued per request.", "يُصدَر عرض سعر واحد لكل طلب.")}
      </p>
      <p className="mb-6 text-sm text-slate-600">
        {t(
          "Configurations that are priced by quote are reviewed by our team. You receive one quote per request — no price is shown before it is issued.",
          "المواصفات التي تُسعَّر بعرض سعر يراجعها فريقنا. يصلك عرض سعر واحد لكل طلب — لا يظهر أي سعر قبل إصداره.",
        )}
      </p>

      {requests.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <FileText className="mx-auto mb-3 h-10 w-10 text-slate-300" />
            <p className="text-slate-600">
              {t(
                "No quote requests yet. When a configuration needs a quote, you can send it from the editor.",
                "لا توجد طلبات عروض سعر بعد. عندما تحتاج مواصفات إلى عرض سعر، يمكنك إرسالها من المحرر.",
              )}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {requests.map((request) => (
            <Link key={request.id} href={`/quotes/${request.id}`} className="block">
              <Card className="transition-shadow hover:shadow-md">
                <CardContent className="flex flex-wrap items-center gap-3 py-4">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {request.productSlug ?? t("Custom configuration", "مواصفات مخصصة")}
                    </p>
                    <p className="text-sm text-slate-500">
                      {t("Quantity", "الكمية")}: {request.quantity} · {formatDate(request.createdAt)}
                    </p>
                  </div>
                  {request.quote && (
                    <span className="font-semibold">
                      {formatMoney(request.quote.totalPrice, request.quote.currency)}
                    </span>
                  )}
                  <Badge variant="secondary">{requestStatusLabel(request.status, language)}</Badge>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
