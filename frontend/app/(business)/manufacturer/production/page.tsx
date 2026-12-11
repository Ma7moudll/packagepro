"use client"

import { useCallback, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { useAuth } from "@/providers/auth-provider"
import { vendorProductionApi } from "@/lib/api/vendor-production"

/**
 * Phase E-3e: vendor production portal. Only the authenticated
 * vendor's assigned POs; QA read-only; customer approvals shown as
 * approved/pending only. Backend authorization is authoritative.
 */
export default function VendorProductionPage() {
  const { user, isLoading: authLoading } = useAuth()
  const router = useRouter()
  const [orders, setOrders] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [progress, setProgress] = useState<Record<string, string>>({})
  const [qaByRun, setQaByRun] = useState<Record<string, any>>({})
  const [reworkByRun, setReworkByRun] = useState<Record<string, any[]>>({})
  const [reworkQty, setReworkQty] = useState<Record<string, string>>({})

  useEffect(() => {
    if (!authLoading && (!user || user.role !== "MANUFACTURER")) router.push("/login")
  }, [user, authLoading, router])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await vendorProductionApi.myOrders()
      setOrders(data)
      const list: any[] = Array.isArray(data) ? data : data?.orders ?? data?.purchaseOrders ?? []
      const qa: Record<string, any> = {}
      const rw: Record<string, any[]> = {}
      for (const po of list) {
        if (po.production?.id) {
          qa[po.production.id] = await vendorProductionApi.getQA(po.production.id).catch(() => null)
          rw[po.production.id] = await vendorProductionApi.listRework(po.production.id).catch(() => [])
        }
      }
      setQaByRun(qa)
      setReworkByRun(rw)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load orders")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (user?.role === "MANUFACTURER") void load()
  }, [user, load])

  const act = async (key: string, fn: () => Promise<unknown>) => {
    if (busy) return
    setBusy(key)
    setError(null)
    try {
      await fn()
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action failed")
    } finally {
      setBusy(null)
    }
  }

  if (authLoading || loading) return <p>Loading production… / جارٍ تحميل الإنتاج…</p>
  if (error && !orders) return <p role="alert">{error}</p>

  const list: any[] = Array.isArray(orders) ? orders : orders?.orders ?? orders?.purchaseOrders ?? []

  return (
    <div>
      <h1>My production / إنتاجي</h1>
      {error ? <p role="alert">{error}</p> : null}
      {list.length === 0 ? (
        <p>No assigned purchase orders. / لا أوامر شراء مسندة.</p>
      ) : (
        list.map((po) => (
          <Card key={po.id}>
            <CardHeader>
              <CardTitle>
                {po.poNumber ?? po.id} <Badge>{po.status}</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p>
                {po.productType ?? ""} {po.production?.status ? `· ${po.production.status}` : ""}
                {po.production?.progressPercent != null ? ` · ${po.production.progressPercent}%` : ""}
              </p>
              {!po.production ? (
                <Button disabled={busy !== null} onClick={() => void act(`start-${po.id}`, () => vendorProductionApi.startProduction(po.id))}>
                  Start production / بدء الإنتاج
                </Button>
              ) : (
                <span>
                  <input
                    aria-label="Progress percent / نسبة التقدم"
                    inputMode="numeric"
                    value={progress[po.production.id] ?? ""}
                    onChange={(e) => setProgress({ ...progress, [po.production.id]: e.target.value })}
                  />
                  <Button
                    disabled={busy !== null || !(progress[po.production.id] ?? "").trim()}
                    onClick={() =>
                      void act(`progress-${po.production.id}`, () =>
                        vendorProductionApi.updateProgress(po.production.id, Number(progress[po.production.id])),
                      )
                    }
                  >
                    Update progress / تحديث التقدم
                  </Button>
                </span>
              )}
              {po.production ? (
                <div>
                  <h3>QA / الجودة</h3>
                  {(qaByRun[po.production.id]?.decisions ?? []).length === 0 ? (
                    <p>No QA decision yet. / لا قرار جودة بعد.</p>
                  ) : (
                    (qaByRun[po.production.id].decisions as any[]).map((d) => (
                      <div key={d.id}>
                        {d.disposition}
                        {d.reason ? ` — ${d.reason}` : ""}
                        {(d.conditions ?? []).map((c: any) => {
                          const approved = (qaByRun[po.production.id].approvals ?? []).some(
                            (a: any) => a.decisionId === d.id && a.conditionId === c.id && a.approved,
                          )
                          return (
                            <div key={c.id}>
                              {c.text} — {approved ? "customer approved / معتمد" : "awaiting approval / بانتظار الموافقة"}
                            </div>
                          )
                        })}
                      </div>
                    ))
                  )}
                  <h3>Rework / إعادة الشغل</h3>
                  {(reworkByRun[po.production.id] ?? []).length === 0 ? (
                    <p>No rework. / لا إعادة شغل.</p>
                  ) : (
                    (reworkByRun[po.production.id] as any[]).map((r) => (
                      <div key={r.id}>
                        Cycle {r.cycle} — {r.status} — produced {r.producedQuantity ?? "—"} defective{" "}
                        {r.defectiveQuantity ?? "—"} required {r.requiredQuantity ?? "—"} reworked{" "}
                        {r.reworkedQuantity ?? "—"} accepted {r.acceptedQuantity ?? "—"} rejected{" "}
                        {r.rejectedQuantity ?? "—"}
                        {r.status === "REQUESTED" ? (
                          <Button disabled={busy !== null} onClick={() => void act(`rw-start-${r.id}`, () => vendorProductionApi.startRework(r.id))}>
                            Start / بدء
                          </Button>
                        ) : null}
                        {r.status === "IN_PROGRESS" ? (
                          <span>
                            <input
                              aria-label="Reworked quantity / الكمية المعاد شغلها"
                              inputMode="numeric"
                              placeholder={`required ${r.requiredQuantity ?? "—"} / المطلوب`}
                              value={reworkQty[r.id] ?? ""}
                              onChange={(e) => setReworkQty({ ...reworkQty, [r.id]: e.target.value })}
                            />
                            <Button
                              disabled={
                                busy !== null ||
                                !/^\d+$/.test((reworkQty[r.id] ?? "").trim())
                              }
                              onClick={() =>
                                void act(`rw-complete-${r.id}`, () =>
                                  vendorProductionApi.completeRework(r.id, Number(reworkQty[r.id])),
                                )
                              }
                            >
                              Complete / إكمال
                            </Button>
                          </span>
                        ) : null}
                      </div>
                    ))
                  )}
                  <h3>Sample photos / صور العينة</h3>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    aria-label="Sample photos / صور العينة"
                    onChange={(e) => {
                      const files = Array.from(e.target.files ?? [])
                      if (!files.length) return
                      if (
                        files.length > 5 ||
                        files.some(
                          (f) =>
                            !["image/jpeg", "image/png", "image/webp"].includes(f.type) ||
                            f.size > 10 * 1024 * 1024,
                        )
                      ) {
                        setError("Photos: max 5, JPEG/PNG/WebP, 10MB each. / الصور: 5 كحد أقصى و10MB لكل صورة.")
                        return
                      }
                      void act(`samples-${po.production.id}`, async () => {
                        const photos = await Promise.all(
                          files.map(
                            (f) =>
                              new Promise<{ fileName: string; mimeType: string; dataBase64: string }>(
                                (resolve, reject) => {
                                  const reader = new FileReader()
                                  reader.onload = () =>
                                    resolve({
                                      fileName: f.name,
                                      mimeType: f.type,
                                      dataBase64: String(reader.result).split(",")[1] ?? "",
                                    })
                                  reader.onerror = reject
                                  reader.readAsDataURL(f)
                                },
                              ),
                          ),
                        )
                        return vendorProductionApi.uploadSamples(po.production.id, photos)
                      })
                    }}
                  />
                </div>
              ) : null}
            </CardContent>
          </Card>
        ))
      )}
    </div>
  )
}
