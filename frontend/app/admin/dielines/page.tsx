"use client"

import { useCallback, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Loader2 } from "lucide-react"
import { useAuth } from "@/providers/auth-provider"
import { useLanguage } from "@/providers/language-provider"
import { dielinesApi } from "@/lib/api/dielines"
import {
  canConfirm,
  dielineErrorText,
  emptyRows,
  fileToBase64,
  MIRRORS,
  PANEL_KINDS,
  payloadFromRows,
  rowsFromPanels,
  ROTATIONS,
  statusLabel,
  type DielineView,
  type PanelRow,
} from "@/lib/admin/dielines"

/**
 * Admin dieline management. Per product: upload a 1:1 dieline (SVG / PDF / AI), say which region of
 * the blank is which face and how it is turned, look at a preview, then confirm. Export for an
 * uploaded dieline stays locked (dieline_pending) until the map is complete and confirmed.
 * Arabic strings are suggestions, not native-reviewed.
 */
export default function AdminDielinesPage() {
  const { user, isLoading: authLoading } = useAuth()
  const router = useRouter()
  const { language } = useLanguage()
  const lang = language === "ar" ? "ar" : "en"
  const t = (en: string, ar: string) => (lang === "ar" ? ar : en)

  const [list, setList] = useState<DielineView[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [rows, setRows] = useState<PanelRow[]>(emptyRows())
  const [dirty, setDirty] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [previewSvg, setPreviewSvg] = useState<string | null>(null)

  useEffect(() => {
    if (!authLoading && (!user || user.role !== "ADMIN")) router.push("/login")
  }, [user, authLoading, router])

  const current = list.find((d) => d.productType === selected) ?? null

  const applyOne = (v: DielineView) => {
    setList((l) => l.map((d) => (d.productType === v.productType ? v : d)))
    setRows(rowsFromPanels(v.panels))
    setDirty(false)
  }

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await dielinesApi.list()
      setList(res.data ?? [])
      setError(res.data ? null : t("The dielines could not be loaded.", "تعذر تحميل الـ dielines."))
    } catch (err) {
      setError(dielineErrorText(err))
    } finally {
      setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (user && user.role === "ADMIN") load()
  }, [user, load])

  const pick = (p: string) => {
    setSelected(p)
    const d = list.find((x) => x.productType === p)
    setRows(rowsFromPanels(d?.panels ?? []))
    setDirty(false)
    setPreviewSvg(null)
    setError(null)
    setNote(null)
  }

  if (authLoading || !user || user.role !== "ADMIN") return null

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    setNote(null)
    try {
      await fn()
    } catch (err) {
      setError(dielineErrorText(err))
    } finally {
      setBusy(false)
    }
  }

  const onFile = (file: File | undefined) => {
    if (!file || !selected) return
    run(async () => {
      const res = await dielinesApi.upload(selected, file.name, await fileToBase64(file))
      if (res.data) {
        applyOne(res.data)
        setPreviewSvg(null)
        setNote(t("Uploaded. The product is dieline_pending until the panel map is saved and confirmed.", "تم الرفع. المنتج dieline_pending لحد ما تحفظ خريطة الأوجه وتأكدها."))
      }
    })
  }

  const saveMap = () =>
    run(async () => {
      if (!selected) return
      const p = payloadFromRows(rows)
      if (!p.ok) throw new Error(p.error)
      const res = await dielinesApi.saveMap(selected, p.panels)
      if (res.data) {
        applyOne(res.data)
        setNote(t("Panel map saved. It is not confirmed yet.", "تم حفظ خريطة الأوجه. لسه ما اتأكدتش."))
      }
    })

  const showPreview = () =>
    run(async () => {
      if (!selected) return
      const res = await dielinesApi.preview(selected)
      setPreviewSvg(res.data?.svg ?? null)
    })

  const confirm = () =>
    run(async () => {
      if (!selected) return
      const res = await dielinesApi.confirm(selected)
      if (res.data) {
        applyOne(res.data)
        setNote(t("Confirmed. This product's uploaded dieline is READY.", "تم التأكيد. الـ dieline المرفوع لهذا المنتج READY."))
      }
    })

  const setRow = (i: number, patch: Partial<PanelRow>) => {
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)))
    setDirty(true)
  }
  const sel = "h-9 rounded-md border border-slate-300 bg-white px-2 text-sm"

  return (
    <div className="min-h-screen bg-slate-50 p-6" dir={lang === "ar" ? "rtl" : "ltr"}>
      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{t("Dieline management", "إدارة الـ dielines")}</h1>
          <p className="mt-1 text-sm text-slate-600">
            {t(
              "Upload the dieline at 1:1 scale (SVG, PDF or AI, vector only), map each face to a region of the blank, check the preview, then confirm. Export stays locked until the map is confirmed.",
              "ارفع الـ dieline بمقياس 1:1 (SVG أو PDF أو AI، vector فقط)، حدد كل وش في أي منطقة من الفرخ، راجع المعاينة، وبعدين أكّد. التصدير يفضل مقفول لحد ما الخريطة تتأكد.",
            )}
          </p>
        </div>

        {loading ? (
          <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>
        ) : (
          <Card>
            <CardHeader><CardTitle>{t("Products", "المنتجات")}</CardTitle></CardHeader>
            <CardContent>
              <div className="grid gap-2 sm:grid-cols-2" data-testid="dieline-products">
                {list.map((d) => (
                  <button
                    key={d.productType}
                    type="button"
                    onClick={() => pick(d.productType)}
                    className={`flex items-center justify-between rounded-md border p-3 text-start text-sm ${selected === d.productType ? "border-slate-900 bg-white" : "border-slate-200 bg-white hover:border-slate-400"}`}
                  >
                    <span className="font-medium">{d.productType}</span>
                    <span className={d.status === "READY" ? "text-emerald-600" : "text-amber-600"} data-testid={`status-${d.productType}`}>{statusLabel(d, lang)}</span>
                  </button>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        {note && <p className="text-sm text-emerald-600">{note}</p>}

        {current && (
          <>
            <Card>
              <CardHeader><CardTitle>{t("1. Dieline file", "1. ملف الـ dieline")} · {current.productType}</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <input type="file" accept=".svg,.pdf,.ai" disabled={busy} aria-label={t("Dieline file", "ملف الـ dieline")} onChange={(e) => onFile(e.target.files?.[0])} />
                <p className="text-xs text-slate-500">{t("SVG: width and height must be in mm, cm, in or pt. No embedded images. Max 5 MB, sides 20 to 2000 mm.", "SVG: العرض والارتفاع بوحدة mm أو cm أو in أو pt. بدون صور مدمجة. حد أقصى 5 ميجا، الأضلاع من 20 إلى 2000 مم.")}</p>
                {current.hasDieline ? (
                  <div className="text-sm text-slate-700" data-testid="dieline-file-info">
                    {current.fileName} · {current.format?.toUpperCase()} · {current.widthMm?.toFixed(1)} × {current.heightMm?.toFixed(1)} mm · {((current.byteSize ?? 0) / 1024).toFixed(0)} KB
                    {current.validation?.warnings.map((w, i) => <p key={i} className="text-xs text-amber-700">{w}</p>)}
                  </div>
                ) : (
                  <p className="text-sm text-slate-500" data-testid="dieline-none">{t("No dieline uploaded. Export is locked.", "لا يوجد dieline مرفوع. التصدير مقفول.")}</p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>{t("2. Panel map", "2. خريطة الأوجه")}</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <p className="text-xs text-slate-500">{t("For each face, give its region on the blank in mm (x, y from the top-left, then width and height) and how the face is turned. Leave a face off if it is not on this dieline.", "لكل وش، اكتب منطقته على الفرخ بالمم (x وy من أعلى اليسار، ثم العرض والارتفاع) واتجاه الوش. سيب الوش لو مش موجود في الـ dieline.")}</p>
                {!current.hasDieline ? (
                  <p className="text-sm text-slate-500">{t("Upload a dieline first.", "ارفع dieline الأول.")}</p>
                ) : (
                  <div className="space-y-2" data-testid="panel-rows">
                    {rows.map((r, i) => (
                      <div key={r.faceId} className="flex flex-wrap items-center gap-2">
                        <label className="flex w-24 items-center gap-1 text-sm font-medium">
                          <input type="checkbox" checked={r.used} onChange={(e) => setRow(i, { used: e.target.checked })} />
                          {r.faceId}
                        </label>
                        <select className={sel} value={r.kind} disabled={!r.used} aria-label={`${r.faceId} type`} onChange={(e) => setRow(i, { kind: e.target.value })}>
                          <option value="">{t("Type", "النوع")}</option>
                          {PANEL_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
                        </select>
                        <select className={sel} value={r.rotation} disabled={!r.used} aria-label={`${r.faceId} rotation`} onChange={(e) => setRow(i, { rotation: e.target.value })}>
                          {ROTATIONS.map((k) => <option key={k} value={k}>{k}°</option>)}
                        </select>
                        <select className={sel} value={r.mirror} disabled={!r.used} aria-label={`${r.faceId} mirror`} onChange={(e) => setRow(i, { mirror: e.target.value })}>
                          {MIRRORS.map((k) => <option key={k} value={k}>{k}</option>)}
                        </select>
                        {(["x", "y", "w", "h"] as const).map((k) => (
                          <Input key={k} value={r[k]} disabled={!r.used} inputMode="decimal" className="w-20" aria-label={`${r.faceId} ${k}`} placeholder={k} onChange={(e) => setRow(i, { [k]: e.target.value } as Partial<PanelRow>)} />
                        ))}
                      </div>
                    ))}
                    <div className="flex gap-2 pt-2">
                      <Button onClick={saveMap} disabled={busy || !dirty}>{t("Save map", "حفظ الخريطة")}</Button>
                      {dirty && <span className="self-center text-xs text-amber-700">{t("Unsaved changes", "تعديلات غير محفوظة")}</span>}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>{t("3. Preview and confirm", "3. المعاينة والتأكيد")}</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={showPreview} disabled={busy || !current.hasDieline || current.panels.length === 0}>{t("Show preview", "عرض المعاينة")}</Button>
                  <Button onClick={confirm} disabled={busy || !canConfirm(current, dirty)} data-testid="confirm-map">{t("Confirm map (set READY)", "تأكيد الخريطة (READY)")}</Button>
                </div>
                <p className="text-xs text-slate-500" data-testid="export-gate">
                  {current.exportGate.export === "locked"
                    ? t(`Export of the uploaded dieline is locked (${current.exportGate.reason}).`, `تصدير الـ dieline المرفوع مقفول (${current.exportGate.reason}).`)
                    : t("Export of the uploaded dieline is unlocked.", "تصدير الـ dieline المرفوع مفتوح.")}
                </p>
                <p className="text-xs text-slate-500">{t("The preview shows each mapped face in its own colour with an F turned by the rotation and mirror, over the uploaded SVG. Check the F is upright on the folded box.", "المعاينة بتعرض كل وش بلون مختلف وحرف F متدار حسب الدوران والـ mirror فوق الـ SVG المرفوع. اتأكد إن الـ F معدول على العلبة المطوية.")}</p>
                {previewSvg && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img data-testid="dieline-preview" alt={t("Panel map preview", "معاينة خريطة الأوجه")} className="w-full rounded border border-slate-200 bg-white" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(previewSvg)}`} />
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </div>
  )
}
