"use client"

import { useCallback, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { DataTable, type Column } from "@/components/admin/data-table"
import { QuoteRequestDetail } from "@/components/admin/quote-request-detail"
import { useAuth } from "@/providers/auth-provider"
import { useLanguage } from "@/providers/language-provider"
import { formatDate } from "@/lib/utils"
import {
  adminQuotesApi,
  type QuoteRequestAdminView,
  type QuoteRequestStatus,
} from "@/lib/api/quotes"
import { QUOTE_REQUEST_STATUSES, requestStatusLabel } from "@/lib/quotes/lifecycle"

/**
 * Batch T211m — roadmap step 2 (G3): the managed-sourcing
 * review queue. Requests arrive from the editor/cart
 * QUOTE_REQUIRED states with their configuration attached;
 * the reviewer works them here — begin review, internal
 * notes, compose the ONE quote, issue it. Supplier dispatch
 * (the SOURCING stage) is roadmap step 3 and has no control
 * here. Arabic strings are suggestions for Mahmoud's review.
 */
export default function AdminQuotesPage() {
  const { user, isLoading: authLoading } = useAuth()
  const { language } = useLanguage()
  const router = useRouter()
  const t = (en: string, ar: string) => (language === "ar" ? ar : en)

  const [requests, setRequests] = useState<QuoteRequestAdminView[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState<string>("all")
  const [loading, setLoading] = useState(true)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  useEffect(() => {
    if (!authLoading && (!user || user.role !== "ADMIN")) {
      router.push("/login")
    }
  }, [user, authLoading, router])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await adminQuotesApi.list({
        page,
        limit: 20,
        status: status === "all" ? undefined : (status as QuoteRequestStatus),
      })
      if (res.success && res.data) {
        setRequests(res.data)
        setTotal(res.pagination?.total ?? res.data.length)
      }
    } catch (err) {
      console.error("Failed to load quote requests:", err)
    } finally {
      setLoading(false)
    }
  }, [page, status])

  useEffect(() => {
    if (user?.role === "ADMIN") void load()
  }, [user, load])

  const columns: Column<QuoteRequestAdminView>[] = [
    {
      header: t("Product", "المنتج"),
      cell: (row) => row.productSlug ?? t("Custom configuration", "مواصفات مخصصة"),
    },
    {
      header: t("Customer", "العميل"),
      cell: (row) => row.customerEmail ?? row.userId,
    },
    {
      header: t("Quantity", "الكمية"),
      cell: (row) => row.quantity,
    },
    {
      header: t("Status", "الحالة"),
      cell: (row) => <Badge variant="secondary">{requestStatusLabel(row.status, language)}</Badge>,
    },
    {
      header: t("Requested", "تاريخ الطلب"),
      cell: (row) => formatDate(row.createdAt, language),
    },
    {
      header: "",
      cell: (row) => (
        <Button size="sm" variant="outline" onClick={() => setSelectedId(row.id)}>
          {t("Open", "فتح")}
        </Button>
      ),
    },
  ]

  return (
    <div className="container mx-auto px-4 py-8">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>{t("Quote requests", "طلبات عروض السعر")}</CardTitle>
            <p className="mt-1 text-sm text-slate-500">
              {t(
                "Managed-sourcing review queue. Supplier prices and margins on this page are internal — the customer sees only the one composed quote.",
                "قائمة مراجعة التوريد المُدار. أسعار المورّدين والهوامش في هذه الصفحة داخلية — العميل يرى فقط عرض السعر الواحد المكوّن.",
              )}
            </p>
          </div>
          <Select value={status} onValueChange={(value) => { setStatus(value); setPage(1) }}>
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("All statuses", "كل الحالات")}</SelectItem>
              {QUOTE_REQUEST_STATUSES.map((value) => (
                <SelectItem key={value} value={value}>
                  {requestStatusLabel(value, language)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardHeader>
        <CardContent>
          <DataTable
            columns={columns}
            rows={requests}
            rowKey={(row) => row.id}
            loading={loading}
            emptyMessage={t("No quote requests found", "لا توجد طلبات عروض سعر")}
            page={page}
            totalPages={Math.max(1, Math.ceil(total / 20))}
            onPageChange={setPage}
          />
          {selectedId && (
            <QuoteRequestDetail
              requestId={selectedId}
              onClose={() => setSelectedId(null)}
              onChanged={() => void load()}
            />
          )}
        </CardContent>
      </Card>
    </div>
  )
}
