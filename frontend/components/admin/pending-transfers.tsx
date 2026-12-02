"use client"

// Batch T77 — the admin pending-transfers queue, mounted on the
// finance page (the money home; T76's judgement). Lists manual
// bank-transfer payments awaiting confirmation and confirms
// them through POST /admin/payments/:orderId/confirm (T73/T77).
// The confirm dialog shows the amount check BEFORE the click —
// the order total and the payment amount side by side — and a
// backend refusal is rendered verbatim (the client surfaces
// the server's message). Bilingual via the admin pages' own
// pattern; the finance page chrome around this block is
// English-only today, which predates this block.

import { useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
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
import { paymentsApi } from "@/lib/api/payments"
import {
  amountsMatch,
  refusalText,
  removeConfirmed,
  type PendingTransfer,
} from "@/lib/admin/pending-transfers"

export function PendingTransfers() {
  const { language } = useLanguage()
  const t = (en: string, ar: string) => (language === "ar" ? ar : en)
  const [rows, setRows] = useState<PendingTransfer[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [selected, setSelected] = useState<PendingTransfer | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    paymentsApi
      .listPendingTransfers()
      .then((res) => {
        if (!cancelled) setRows(res.data ?? [])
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

  const confirm = async () => {
    if (!selected) return
    setSubmitting(true)
    setError(null)
    try {
      await paymentsApi.confirmTransfer(selected.orderId)
      setRows((current) => removeConfirmed(current, selected.orderId))
      setSelected(null)
    } catch (err) {
      setError(refusalText(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">
          {t("Pending transfers", "تحويلات قيد الانتظار")}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
          </div>
        ) : loadError ? (
          <p className="text-sm text-red-600">{loadError}</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-slate-500">
            {t("No pending transfers.", "لا توجد تحويلات قيد الانتظار.")}
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("Order", "الطلب")}</TableHead>
                <TableHead>{t("Customer", "العميل")}</TableHead>
                <TableHead>{t("Amount", "المبلغ")}</TableHead>
                <TableHead>{t("Reference", "المرجع")}</TableHead>
                <TableHead>{t("Since", "منذ")}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.orderId}>
                  <TableCell>{row.orderNumber}</TableCell>
                  <TableCell>{row.customerName}</TableCell>
                  <TableCell>
                    {row.amount.toFixed(2)} {row.currency.toUpperCase()}
                  </TableCell>
                  <TableCell>
                    <code className="text-xs">{row.reference}</code>
                  </TableCell>
                  <TableCell>{new Date(row.createdAt).toLocaleString()}</TableCell>
                  <TableCell>
                    <Button
                      size="sm"
                      onClick={() => {
                        setError(null)
                        setSelected(row)
                      }}
                    >
                      {t("Confirm", "تأكيد")}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <Dialog open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Confirm transfer", "تأكيد التحويل")}</DialogTitle>
            <DialogDescription>
              {selected
                ? `${selected.orderNumber} — ${selected.customerName} — ${selected.reference}`
                : ""}
            </DialogDescription>
          </DialogHeader>
          {selected && (
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-600">{t("Order total", "إجمالي الطلب")}</span>
                <span>
                  {selected.orderTotal.toFixed(2)} {selected.currency.toUpperCase()}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">{t("Payment amount", "مبلغ الدفع")}</span>
                <span>
                  {selected.amount.toFixed(2)} {selected.currency.toUpperCase()}
                </span>
              </div>
              {!amountsMatch(selected) && (
                <p className="text-red-600">
                  {t(
                    "The amounts differ. The confirmation will be refused until the mismatch is resolved.",
                    "المبلغ مختلف. سيتم رفض التأكيد حتى تتم تسوية الفرق.",
                  )}
                </p>
              )}
              {error && <p className="text-red-600">{error}</p>}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelected(null)} disabled={submitting}>
              {t("Cancel", "إلغاء")}
            </Button>
            <Button onClick={confirm} disabled={submitting}>
              {submitting ? t("Confirming...", "جارٍ التأكيد...") : t("Confirm", "تأكيد")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
