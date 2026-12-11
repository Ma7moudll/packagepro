"use client"

import { useCallback, useEffect, useState } from "react"
import { useParams, useRouter } from "next/navigation"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { useAuth } from "@/providers/auth-provider"
import {
  adminProductionApi,
  type AdminOrderProduction,
} from "@/lib/api/admin-production"
import { ApiClientError } from "@/lib/api/client"

/**
 * Phase E-3a: admin read-only production visibility for one order.
 * Separate section per purchase order; no write controls anywhere.
 * Backend authorization is authoritative; this guard only mirrors
 * the other admin pages.
 */
export default function AdminOrderProductionPage() {
  const { user, isLoading: authLoading } = useAuth()
  const router = useRouter()
  const params = useParams()
  const orderId = String(params?.id ?? "")
  const [data, setData] = useState<AdminOrderProduction | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notFound, setNotFound] = useState(false)

  useEffect(() => {
    if (!authLoading && (!user || user.role !== "ADMIN")) {
      router.push("/login")
    }
  }, [user, authLoading, router])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    setNotFound(false)
    try {
      setData(await adminProductionApi.getOrderProduction(orderId))
    } catch (e) {
      if (e instanceof ApiClientError && e.status === 404) setNotFound(true)
      else setError(e instanceof Error ? e.message : "Failed to load production")
    } finally {
      setLoading(false)
    }
  }, [orderId])

  useEffect(() => {
    if (user?.role === "ADMIN") void load()
  }, [user, load])

  if (authLoading || loading) return <p>Loading production…</p>
  if (notFound) return <p>Order not found.</p>
  if (error)
    return (
      <div>
        <p>Could not load production: {error}</p>
        <button onClick={() => void load()}>Retry</button>
      </div>
    )
  if (!data) return <p>No production data.</p>

  return (
    <div>
      <h1>
        Production — {data.order.orderNumber} <Badge>{data.order.status}</Badge>
        {data.order.shipmentReady ? <Badge>Ready to ship</Badge> : null}
      </h1>
      {data.purchaseOrders.length === 0 ? (
        <p>No purchase orders for this order yet.</p>
      ) : (
        data.purchaseOrders.map((po) => (
          <Card key={po.id}>
            <CardHeader>
              <CardTitle>
                {po.poNumber} — {po.vendor.companyName} <Badge>{po.status}</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {!po.production ? (
                <p>Production not started (no run recorded).</p>
              ) : (
                <div>
                  <p>
                    Run {po.production.status} · {po.production.progressPercent}%
                    {po.production.startedAt ? ` · started ${po.production.startedAt}` : ""}
                    {po.production.completedAt ? ` · completed ${po.production.completedAt}` : ""}
                  </p>
                  <h3>Progress history</h3>
                  {po.production.progressHistory.length === 0 ? (
                    <p>No progress events recorded.</p>
                  ) : (
                    <ul>
                      {po.production.progressHistory.map((e) => (
                        <li key={e.id}>
                          {e.recordedAt} — {e.fromPercent ?? "?"}% → {e.toPercent ?? "?"}%
                        </li>
                      ))}
                    </ul>
                  )}
                  <h3>Samples</h3>
                  {po.production.samples.length === 0 ? (
                    <p>No samples recorded.</p>
                  ) : (
                    <ul>
                      {po.production.samples.map((s) => (
                        <li key={s.id}>
                          {s.createdAt} — {s.status}
                          {s.supersededById ? " (superseded)" : ""}
                          {s.revisionNotes ? ` — ${s.revisionNotes}` : ""}
                        </li>
                      ))}
                    </ul>
                  )}
                  <h3>QA</h3>
                  {po.production.inspections.length === 0 ? (
                    <p>No QA inspections recorded.</p>
                  ) : (
                    <ul>
                      {po.production.inspections.map((i) => (
                        <li key={i.id}>
                          {i.createdAt} — {i.status} (checklist {i.checklistVersion})
                        </li>
                      ))}
                      {po.production.decisions.map((d) => (
                        <li key={d.id}>
                          Decision {d.disposition} by {d.decidedByRole}
                          {d.customerApprovals.length > 0
                            ? ` · customer approvals: ${d.customerApprovals.length}`
                            : ""}
                        </li>
                      ))}
                    </ul>
                  )}
                  <h3>Rework</h3>
                  {po.production.reworkRecords.length === 0 ? (
                    <p>No rework recorded.</p>
                  ) : (
                    <ul>
                      {po.production.reworkRecords.map((r) => (
                        <li key={r.id}>
                          {r.createdAt} — {r.status} — {r.reason}
                          {r.requiredQuantity != null ? ` · required ${r.requiredQuantity}` : ""}
                          {r.acceptedQuantity != null ? ` · accepted ${r.acceptedQuantity}` : ""}
                          {r.rejectedQuantity != null ? ` · rejected ${r.rejectedQuantity}` : ""}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        ))
      )}
    </div>
  )
}
