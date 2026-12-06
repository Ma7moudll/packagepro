"use client"

import { useCallback, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { DataTable, type Column } from "@/components/admin/data-table"
import { useAuth } from "@/providers/auth-provider"
import { useLanguage } from "@/providers/language-provider"
import { formatDate } from "@/lib/utils"
import {
  adminSupplierRfqsApi,
  type SupplierRfqAdminView,
  type SupplierRfqStatus,
} from "@/lib/api/supplier-rfqs"

const RFQ_STATUSES: SupplierRfqStatus[] = ["OPEN", "APPROVED", "CLOSED", "EXPIRED"]

/**
 * Mission Stage 3 (roadmap step 3): the supplier RFQ console.
 * An admin opens an RFQ when the supplier-cost engine finds no
 * approved price (RFQ_REQUIRED), compares the invited vendors'
 * responses side by side, and decides: approving a response
 * creates the approved price tier it becomes — the ONLY way an
 * RFQ price turns into a cost basis. Everything on this page is
 * internal: vendor prices never leave it toward a customer.
 * Arabic strings are suggestions for Mahmoud's review.
 */
export default function AdminSupplierRfqsPage() {
  const { user, isLoading: authLoading } = useAuth()
  const { language } = useLanguage()
  const router = useRouter()
  const t = (en: string, ar: string) => (language === "ar" ? ar : en)

  const [rfqs, setRfqs] = useState<SupplierRfqAdminView[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState<string>("all")
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<SupplierRfqAdminView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Create form (deliberately minimal: the spec fields the
  // engine prices against, plus an optional quote-request link).
  const [form, setForm] = useState({
    quoteRequestId: "",
    productId: "",
    materialCode: "",
    quantity: "100",
    currency: "EGP",
    vendorIds: "",
    configuration: "{}",
  })

  useEffect(() => {
    if (!authLoading && (!user || user.role !== "ADMIN")) {
      router.push("/login")
    }
  }, [user, authLoading, router])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await adminSupplierRfqsApi.list({
        page,
        limit: 20,
        status: status === "all" ? undefined : (status as SupplierRfqStatus),
      })
      if (res.success && res.data) {
        setRfqs(res.data)
        setTotal(res.pagination?.total ?? res.data.length)
      }
    } catch (err) {
      console.error("Failed to load supplier RFQs:", err)
    } finally {
      setLoading(false)
    }
  }, [page, status])

  useEffect(() => {
    if (user?.role === "ADMIN") void load()
  }, [user, load])

  const openDetail = useCallback(async (id: string) => {
    setError(null)
    try {
      const res = await adminSupplierRfqsApi.get(id)
      if (res.success && res.data) setSelected(res.data)
    } catch (err) {
      console.error("Failed to load supplier RFQ:", err)
      setError(t("Could not load this RFQ.", "تعذر تحميل طلب التسعير هذا."))
    }
  }, [])

  const act = useCallback(
    async (fn: () => Promise<{ success: boolean; data?: SupplierRfqAdminView }>) => {
      setBusy(true)
      setError(null)
      try {
        const res = await fn()
        if (res.success && res.data) {
          setSelected(res.data)
          void load()
        }
      } catch (err) {
        console.error("Supplier RFQ action failed:", err)
        setError(t("The action was refused — see the RFQ state.", "تم رفض الإجراء — راجع حالة طلب التسعير."))
      } finally {
        setBusy(false)
      }
    },
    [load],
  )

  const create = useCallback(async () => {
    setBusy(true)
    setError(null)
    try {
      let configuration: Record<string, unknown>
      try {
        configuration = JSON.parse(form.configuration) as Record<string, unknown>
      } catch {
        setError(t("Configuration must be valid JSON.", "يجب أن تكون المواصفات JSON صالحة."))
        return
      }
      const vendorIds = form.vendorIds
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean)
      const res = await adminSupplierRfqsApi.create({
        quoteRequestId: form.quoteRequestId.trim() || null,
        productId: form.productId.trim() || null,
        materialCode: form.materialCode.trim() || null,
        quantity: Number(form.quantity),
        currency: form.currency.trim() || "EGP",
        configuration,
        vendorIds: vendorIds.length > 0 ? vendorIds : null,
      })
      if (res.success && res.data) {
        setSelected(res.data)
        void load()
      }
    } catch (err) {
      console.error("Failed to create supplier RFQ:", err)
      setError(
        t(
          "Creation was refused — check the spec and that the named vendors are eligible.",
          "تم رفض الإنشاء — تحقق من المواصفات ومن أهلية المورّدين المحددين.",
        ),
      )
    } finally {
      setBusy(false)
    }
  }, [form, load])

  const columns: Column<SupplierRfqAdminView>[] = [
    {
      header: t("Product", "المنتج"),
      cell: (row) => row.productSlug ?? row.productId ?? t("Material spec", "مواصفة خامة"),
    },
    { header: t("Quantity", "الكمية"), cell: (row) => row.quantity },
    {
      header: t("Invited / responded", "مدعوون / ردّوا"),
      cell: (row) =>
        `${row.invitations.length} / ${row.invitations.filter((inv) => inv.response !== null).length}`,
    },
    {
      header: t("Status", "الحالة"),
      cell: (row) => <Badge variant="secondary">{row.status}</Badge>,
    },
    { header: t("Opened", "تاريخ الفتح"), cell: (row) => formatDate(row.createdAt, language) },
    {
      header: "",
      cell: (row) => (
        <Button size="sm" variant="outline" onClick={() => void openDetail(row.id)}>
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
            <CardTitle>{t("Supplier RFQs", "طلبات تسعير المورّدين")}</CardTitle>
            <p className="mt-1 text-sm text-slate-500">
              {t(
                "Opened when no approved supplier price exists. Approving a response creates the approved price tier — a response is never a price on its own. Everything here is internal.",
                "تُفتح عند غياب سعر مورّد معتمد. اعتماد أي ردّ ينشئ شريحة السعر المعتمدة — الرد وحده لا يصبح سعرًا أبدًا. كل ما هنا داخلي.",
              )}
            </p>
          </div>
          <Select value={status} onValueChange={(value) => { setStatus(value); setPage(1) }}>
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("All statuses", "كل الحالات")}</SelectItem>
              {RFQ_STATUSES.map((value) => (
                <SelectItem key={value} value={value}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardHeader>
        <CardContent>
          {error && <p className="mb-4 text-sm text-red-600">{error}</p>}
          <DataTable
            columns={columns}
            rows={rfqs}
            rowKey={(row) => row.id}
            loading={loading}
            emptyMessage={t("No supplier RFQs found", "لا توجد طلبات تسعير")}
            page={page}
            totalPages={Math.max(1, Math.ceil(total / 20))}
            onPageChange={setPage}
          />

          <div className="mt-8 grid gap-4 md:grid-cols-3">
            <Input
              placeholder={t("Quote request id (optional)", "رقم طلب العميل (اختياري)")}
              value={form.quoteRequestId}
              onChange={(e) => setForm({ ...form, quoteRequestId: e.target.value })}
            />
            <Input
              placeholder={t("Product id", "رقم المنتج")}
              value={form.productId}
              onChange={(e) => setForm({ ...form, productId: e.target.value })}
            />
            <Input
              placeholder={t("Material code", "كود الخامة")}
              value={form.materialCode}
              onChange={(e) => setForm({ ...form, materialCode: e.target.value })}
            />
            <Input
              placeholder={t("Quantity", "الكمية")}
              type="number"
              value={form.quantity}
              onChange={(e) => setForm({ ...form, quantity: e.target.value })}
            />
            <Input
              placeholder={t("Currency", "العملة")}
              value={form.currency}
              onChange={(e) => setForm({ ...form, currency: e.target.value })}
            />
            <Input
              placeholder={t("Vendor ids, comma-separated (blank = all eligible)", "أرقام المورّدين بفواصل (فارغ = كل المؤهلين)")}
              value={form.vendorIds}
              onChange={(e) => setForm({ ...form, vendorIds: e.target.value })}
            />
            <Input
              className="md:col-span-3"
              placeholder={t("Configuration JSON", "المواصفات JSON")}
              value={form.configuration}
              onChange={(e) => setForm({ ...form, configuration: e.target.value })}
            />
          </div>
          <Button className="mt-4" disabled={busy} onClick={() => void create()}>
            {t("Open RFQ", "فتح طلب تسعير")}
          </Button>

          {selected && (
            <div className="mt-8 rounded border p-4">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold">
                  {t("RFQ", "طلب التسعير")} {selected.id} — {selected.status}
                </h3>
                <div className="flex gap-2">
                  {selected.status === "OPEN" && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void act(() => adminSupplierRfqsApi.close(selected.id))}
                    >
                      {t("Close RFQ", "إغلاق الطلب")}
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>
                    {t("Dismiss", "إخفاء")}
                  </Button>
                </div>
              </div>
              <p className="mt-1 text-sm text-slate-500">
                {t("Quantity", "الكمية")} {selected.quantity} · {selected.currency}
                {selected.quoteRequestId
                  ? ` · ${t("Quote request", "طلب العميل")} ${selected.quoteRequestId}`
                  : ""}
              </p>
              <div className="mt-4 grid gap-3">
                {selected.invitations.map((invitation) => (
                  <div key={invitation.id} className="rounded border p-3">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">{invitation.companyName || invitation.vendorId}</span>
                      <Badge variant="secondary">{invitation.status}</Badge>
                    </div>
                    {invitation.response ? (
                      <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
                        <span>
                          {invitation.response.unitCost.toFixed(2)} {invitation.response.currency}
                          {t(" / unit", " / للوحدة")}
                        </span>
                        <span>
                          {t("Lead", "التنفيذ")}: {invitation.response.leadTimeDays ?? "—"}
                          {t(" days", " يوم")}
                        </span>
                        <span>
                          {t("Valid until", "صالح حتى")} {formatDate(invitation.response.validUntil, language)}
                        </span>
                        <Badge variant="secondary">{invitation.response.status}</Badge>
                        {selected.status === "OPEN" && invitation.response.status === "PENDING" && (
                          <>
                            <Button
                              size="sm"
                              disabled={busy}
                              onClick={() =>
                                void act(() =>
                                  adminSupplierRfqsApi.approve(selected.id, invitation.response!.id),
                                )
                              }
                            >
                              {t("Approve → price tier", "اعتماد ← شريحة سعر")}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() =>
                                void act(() =>
                                  adminSupplierRfqsApi.reject(selected.id, invitation.response!.id),
                                )
                              }
                            >
                              {t("Reject", "رفض")}
                            </Button>
                          </>
                        )}
                      </div>
                    ) : (
                      <p className="mt-2 text-sm text-slate-500">{t("No response yet", "لا رد بعد")}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
