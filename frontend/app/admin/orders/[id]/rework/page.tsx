"use client"

import { useCallback, useEffect, useState } from "react"
import { useParams, useRouter } from "next/navigation"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { useAuth } from "@/providers/auth-provider"
import {
  adminProductionApi,
  type AdminOrderProduction,
} from "@/lib/api/admin-production"
import { adminReworkApi, type ReworkRecord } from "@/lib/api/admin-rework"

/**
 * Phase E-3c: admin rework management. Closure is NOT done here —
 * it remains a QA re-inspection decision in E-3b. The six
 * quantities are shown exactly as recorded, never derived.
 */
export default function AdminOrderReworkPage() {
  const { user, isLoading: authLoading } = useAuth()
  const router = useRouter()
  const params = useParams()
  const orderId = String(params?.id ?? "")
  const [order, setOrder] = useState<AdminOrderProduction | null>(null)
  const [byRun, setByRun] = useState<Record<string, ReworkRecord[]>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [reassign, setReassign] = useState<Record<string, { vendorId: string; reason: string }>>({})
  const [completeQty, setCompleteQty] = useState<Record<string, string>>({})

  useEffect(() => {
    if (!authLoading && (!user || user.role !== "ADMIN")) router.push("/login")
  }, [user, authLoading, router])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await adminProductionApi.getOrderProduction(orderId)
      setOrder(data)
      const entries: Record<string, ReworkRecord[]> = {}
      for (const po of data.purchaseOrders) {
        if (po.production) entries[po.production.id] = await adminReworkApi.listForProduction(po.production.id)
      }
      setByRun(entries)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load rework")
    } finally {
      setLoading(false)
    }
  }, [orderId])

  useEffect(() => {
    if (user?.role === "ADMIN") void load()
  }, [user, load])

  const act = async (key: string, fn: () => Promise<unknown>) => {
    if (busy) return
    setBusy(key)
    setError(null)
    try {
      await fn()
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Rework action failed")
    } finally {
      setBusy(null)
    }
  }

  if (authLoading || loading) return <p>Loading rework… / جارٍ تحميل إعادة الشغل…</p>
  if (!order) return <p>{error ?? "Order not found."}</p>

  const qty = (label: string, v: number | null) => (
    <span key={label}>
      {label}: {v ?? "—"}{" "}
    </span>
  )

  return (
    <div>
      <h1>
        Rework / إعادة الشغل — {order.order.orderNumber} <Badge>{order.order.status}</Badge>
      </h1>
      <p>Closure happens through QA re-inspection, not here. / الإغلاق عبر إعادة فحص الجودة، ليس من هنا.</p>
      {error ? <p role="alert">{error}</p> : null}
      {order.purchaseOrders.map((po) => {
        const run = po.production
        const records = run ? byRun[run.id] ?? [] : []
        return (
          <Card key={po.id}>
            <CardHeader>
              <CardTitle>
                {po.poNumber} — {po.vendor.companyName} <Badge>{po.status}</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {!run ? (
                <p>Production not started — no rework.</p>
              ) : records.length === 0 ? (
                <p>No rework recorded. / لا إعادة شغل مسجلة.</p>
              ) : (
                <ul>
                  {records.map((r) => {
                    const form = reassign[r.id] ?? { vendorId: "", reason: "" }
                    const history = Array.isArray(r.assignmentHistory)
                      ? (r.assignmentHistory as Array<Record<string, unknown>>)
                      : []
                    return (
                      <li key={r.id}>
                        Cycle {r.cycle} — {r.status} — {r.reason}
                        <div>
                          {qty("produced", r.producedQuantity)}
                          {qty("defective", r.defectiveQuantity)}
                          {qty("required", r.requiredQuantity)}
                          {qty("reworked", r.reworkedQuantity)}
                          {qty("accepted", r.acceptedQuantity)}
                          {qty("rejected", r.rejectedQuantity)}
                        </div>
                        <div>Current vendor / المورد الحالي: {r.assignedVendorId ?? "—"}</div>
                        {history.map((h, idx) => (
                          <div key={idx}>
                            Assignment: {String(h.fromVendorId ?? "—")} → {String(h.toVendorId ?? "—")} —{" "}
                            {String(h.reason ?? "")}
                          </div>
                        ))}
                        {r.status === "REQUESTED" ? (
                          <Button disabled={busy !== null} onClick={() => void act(`start-${r.id}`, () => adminReworkApi.start(r.id))}>
                            Start / بدء
                          </Button>
                        ) : null}
                        {r.status === "IN_PROGRESS" ? (
                          <span>
                            <input
                              aria-label="Reworked quantity / الكمية المعاد شغلها"
                              inputMode="numeric"
                              value={completeQty[r.id] ?? ""}
                              onChange={(e) => setCompleteQty({ ...completeQty, [r.id]: e.target.value })}
                            />
                            <Button
                              disabled={busy !== null || !(completeQty[r.id] ?? "").trim()}
                              onClick={() =>
                                void act(`complete-${r.id}`, () =>
                                  adminReworkApi.complete(r.id, Number(completeQty[r.id])),
                                )
                              }
                            >
                              Complete / إكمال
                            </Button>
                          </span>
                        ) : null}
                        <span>
                          <input
                            aria-label="New vendor id / معرف المورد الجديد"
                            placeholder="New vendor id / المورد الجديد"
                            value={form.vendorId}
                            onChange={(e) => setReassign({ ...reassign, [r.id]: { ...form, vendorId: e.target.value } })}
                          />
                          <input
                            aria-label="Reassign reason / سبب إعادة الإسناد"
                            placeholder="Reason / السبب"
                            value={form.reason}
                            onChange={(e) => setReassign({ ...reassign, [r.id]: { ...form, reason: e.target.value } })}
                          />
                          <Button
                            disabled={busy !== null || !form.vendorId.trim() || !form.reason.trim()}
                            onClick={() =>
                              void act(`reassign-${r.id}`, () =>
                                adminReworkApi.reassign(r.id, form.vendorId.trim(), form.reason.trim()),
                              )
                            }
                          >
                            Reassign / إعادة إسناد
                          </Button>
                        </span>
                      </li>
                    )
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        )
      })}
    </div>
  )
}
