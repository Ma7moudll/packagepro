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
import { adminQaApi, type QaDisposition, type QaState } from "@/lib/api/admin-qa"

/**
 * Phase E-3b: admin QA workflow over the existing QA routes.
 * Admin is QA owner for v1 (approved decision); backend
 * authorization remains authoritative. PENDING_INSPECTION is the
 * pre-decision state and is never offered as a decision.
 */
const DISPOSITIONS: QaDisposition[] = [
  "PASSED",
  "CONDITIONALLY_ACCEPTED",
  "REWORK_REQUIRED",
  "REJECTED",
]

export default function AdminOrderQaPage() {
  const { user, isLoading: authLoading } = useAuth()
  const router = useRouter()
  const params = useParams()
  const orderId = String(params?.id ?? "")
  const [order, setOrder] = useState<AdminOrderProduction | null>(null)
  const [qaByRun, setQaByRun] = useState<Record<string, QaState>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [decisionReason, setDecisionReason] = useState("")
  const [approvalForm, setApprovalForm] = useState<Record<string, { channel: string; evidenceRef: string }>>({})

  useEffect(() => {
    if (!authLoading && (!user || user.role !== "ADMIN")) router.push("/login")
  }, [user, authLoading, router])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await adminProductionApi.getOrderProduction(orderId)
      setOrder(data)
      const entries: Record<string, QaState> = {}
      for (const po of data.purchaseOrders) {
        if (po.production) entries[po.production.id] = await adminQaApi.getQA(po.production.id)
      }
      setQaByRun(entries)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load QA")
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
      setError(e instanceof Error ? e.message : "QA action failed")
    } finally {
      setBusy(null)
    }
  }

  if (authLoading || loading) return <p>Loading QA… / جارٍ تحميل الجودة…</p>
  if (!order) return <p>{error ?? "Order not found."}</p>

  return (
    <div>
      <h1>
        QA — {order.order.orderNumber} <Badge>{order.order.status}</Badge>
      </h1>
      {error ? <p role="alert">{error}</p> : null}
      {order.purchaseOrders.map((po) => {
        const run = po.production
        const qa = run ? qaByRun[run.id] : undefined
        return (
          <Card key={po.id}>
            <CardHeader>
              <CardTitle>
                {po.poNumber} — {po.vendor.companyName} <Badge>{po.status}</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {!run ? (
                <p>Production not started — QA unavailable.</p>
              ) : (
                <div>
                  <Button
                    disabled={busy !== null}
                    onClick={() => void act(`create-${run.id}`, () => adminQaApi.createInspection(run.id))}
                  >
                    New inspection / فحص جديد
                  </Button>
                  <Button
                    disabled={busy !== null}
                    onClick={() => void act(`complete-${run.id}`, () => adminQaApi.completeQA(run.id))}
                  >
                    Complete QA / إكمال الجودة
                  </Button>
                  {!qa || qa.inspections.length === 0 ? (
                    <p>No QA inspections recorded.</p>
                  ) : (
                    <ul>
                      {qa.inspections.map((i) => {
                        const decision = qa.decisions.find((d) => d.inspectionId === i.id)
                        return (
                          <li key={i.id}>
                            {i.createdAt} — {i.status}
                            {decision ? (
                              <> — {decision.disposition}</>
                            ) : i.status === "SUBMITTED" ? (
                              <> — PENDING_INSPECTION (awaiting decision)</>
                            ) : null}
                            {i.status === "DRAFT" ? (
                              <>
                                {["dimensional_accuracy","material_quality","print_quality","color_accuracy","finish_quality","packaging"].map((key) => (
                                  <span key={key}>
                                    {key}
                                    <Button disabled={busy !== null} onClick={() => void act(`item-${i.id}-${key}-pass`, () => adminQaApi.updateItems(i.id, [{ key, result: "pass" }]))}>pass</Button>
                                    <Button disabled={busy !== null} onClick={() => void act(`item-${i.id}-${key}-fail`, () => adminQaApi.updateItems(i.id, [{ key, result: "fail" }]))}>fail</Button>
                                  </span>
                                ))}
                              </>
                            ) : null}
                            {i.status === "DRAFT" ? (
                              <Button
                                disabled={busy !== null}
                                onClick={() => void act(`submit-${i.id}`, () => adminQaApi.submitInspection(i.id))}
                              >
                                Submit
                              </Button>
                            ) : null}
                            {i.status === "SUBMITTED" && !decision ? (
                              <input
                                aria-label="Decision reason / سبب القرار"
                                placeholder="Reason (required unless PASSED) / السبب"
                                value={decisionReason}
                                onChange={(e) => setDecisionReason(e.target.value)}
                              />
                            ) : null}
                            {i.status === "SUBMITTED" && !decision
                              ? DISPOSITIONS.map((d) => (
                                  <Button
                                    key={d}
                                    disabled={busy !== null || (d !== "PASSED" && !decisionReason.trim())}
                                    onClick={() =>
                                      void act(`decision-${i.id}-${d}`, () =>
                                        adminQaApi.recordDecision(i.id, { disposition: d, ...(d !== "PASSED" ? { reason: decisionReason } : {}) }),
                                      )
                                    }
                                  >
                                    {d}
                                  </Button>
                                ))
                              : null}
                            {decision?.conditions?.map((c) => {
                              const approved = qa.approvals.some(
                                (a) => a.decisionId === decision.id && a.conditionId === c.id,
                              )
                              const form = approvalForm[c.id] ?? { channel: "", evidenceRef: "" }
                              const approval = qa.approvals.find(
                                (a) => a.decisionId === decision.id && a.conditionId === c.id,
                              )
                              return (
                                <div key={c.id}>
                                  Condition / الشرط: {c.text}
                                  {c.affectsDeliveredProduct
                                    ? approved
                                      ? ` — customer approved / معتمد من العميل (${approval?.channel}, ${approval?.evidenceRef ?? ""}, recorded by / سجّلها ${approval?.recordedById ?? ""})`
                                      : " — awaiting customer approval / بانتظار موافقة العميل"
                                    : " — internal / داخلي"}
                                  {c.affectsDeliveredProduct && !approved ? (
                                    <span>
                                      <select
                                        aria-label="Approval channel / قناة الموافقة"
                                        value={form.channel}
                                        onChange={(e) =>
                                          setApprovalForm({ ...approvalForm, [c.id]: { ...form, channel: e.target.value } })
                                        }
                                      >
                                        <option value="">Channel / القناة</option>
                                        <option value="admin_recorded_whatsapp">WhatsApp</option>
                                        <option value="admin_recorded_email">Email / بريد</option>
                                        <option value="admin_recorded_phone">Phone / هاتف</option>
                                      </select>
                                      <input
                                        aria-label="Evidence reference / مرجع الدليل"
                                        placeholder="Evidence reference / مرجع الدليل"
                                        value={form.evidenceRef}
                                        onChange={(e) =>
                                          setApprovalForm({ ...approvalForm, [c.id]: { ...form, evidenceRef: e.target.value } })
                                        }
                                      />
                                      <Button
                                        disabled={busy !== null || !form.channel || !form.evidenceRef.trim()}
                                        onClick={() =>
                                          void act(`approval-${c.id}`, () =>
                                            adminQaApi.recordCustomerApproval(decision.id, {
                                              conditionId: c.id,
                                              channel: form.channel,
                                              evidenceRef: form.evidenceRef.trim(),
                                            }),
                                          )
                                        }
                                      >
                                        Record approval / تسجيل الموافقة
                                      </Button>
                                    </span>
                                  ) : null}
                                </div>
                              )
                            })}
                          </li>
                        )
                      })}
                    </ul>
                  )}
                  {qa && qa.rework.length > 0 ? (
                    <p>Rework: {qa.rework.map((r) => `${r.status}`).join(", ")}</p>
                  ) : null}
                </div>
              )}
            </CardContent>
          </Card>
        )
      })}
    </div>
  )
}
