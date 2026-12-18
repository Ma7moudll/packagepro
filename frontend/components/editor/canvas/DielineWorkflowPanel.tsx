"use client"

// Q6 — the dieline workflow strip, rendered by DielineCanvas above
// the dieline view in the editor's Dieline mode (the single surface
// every dieline state passes through: canonical view, M7 fallback,
// deferred placeholder). Three steps, in the site's wording style:
//   1. Download the template — the product's real dieline at the
//      CURRENT dimensions (the exact bytes of the existing exports;
//      see lib/editor/services/dieline-workflow.ts). Deferred
//      products show the catalogue's recorded reason; a failed
//      resolution shows its block. No substitute geometry, ever.
//   2. Create the design in your own graphic tool (informational).
//   3. Upload the ready design — UNAVAILABLE, and shown as such: the
//      server has no endpoint that receives a design file for a
//      design (measured; the backend service contract exists but is
//      unrouted). There is deliberately no file input here: a control
//      that cannot store anything must not pretend to accept a file,
//      and nothing in this strip ever claims an upload succeeded.
// No manufacturing or certification claim is made anywhere here.

import { useEffect, useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { Download, PenTool, Upload } from "lucide-react"
import { useLanguage } from "@/providers/language-provider"
import { useDesignStore } from "@/lib/editor/state/store"
import type { DielineResolution } from "@/lib/editor/geometry/resolve-dieline"
import {
  resolveTemplateDownload,
  downloadTemplateFile,
  libraryTemplateCaptionDims,
  READY_DESIGN_UPLOAD,
} from "@/lib/editor/services/dieline-workflow"

interface DielineWorkflowPanelProps {
  resolution?: DielineResolution
}

export function DielineWorkflowPanel({ resolution }: DielineWorkflowPanelProps) {
  const { language } = useLanguage()
  const product = useDesignStore((s) => s.product)
  const model = useDesignStore((s) => s.model)
  const layers = useDesignStore((s) => s.layers)
  const backgroundColor = useDesignStore((s) => s.canvas.backgroundColor)

  const template = useMemo(
    () =>
      resolveTemplateDownload({
        support: product?.support,
        supportReason: product?.supportReason,
        catalogueSlug: product?.slug,
        resolution,
        model: {
          type: model.type,
          dimensions: model.dimensions,
          thickness: model.thickness,
          faces: model.faces,
        },
        layers,
        backgroundColor,
      }),
    [product?.support, product?.supportReason, product?.slug, resolution, model, layers, backgroundColor],
  )

  const [downloaded, setDownloaded] = useState<string | null>(null)
  useEffect(() => {
    setDownloaded(null)
  }, [template.kind === "ready" ? template.fileName : template.kind])

  const t = (en: string, ar: string) => (language === "ar" ? ar : en)
  const dims = model.dimensions
  // T227m: for a LIBRARY template whose entry carries the
  // flat-pattern spec contract (bag / flat types), the store
  // model's middle field is the product's nominal thickness, so
  // the generic triple would read it as a dimension; the
  // caption uses the entry spec's planar pair instead (see
  // libraryTemplateCaptionDims). Every other template keeps the
  // generic L×W×H caption exactly as before.
  const captionDims =
    template.kind === "ready" && template.source === "library"
      ? libraryTemplateCaptionDims(product?.slug)
      : undefined
  const dimsLabel = captionDims
    ? `${captionDims.length} × ${captionDims.width} mm`
    : `${dims.length} × ${dims.width} × ${dims.height} mm`
  const productLabel = product?.name ?? model.type

  const handleDownload = () => {
    if (template.kind !== "ready") return
    downloadTemplateFile(template)
    setDownloaded(template.fileName)
  }

  return (
    <div
      className="bg-white border-b px-4 py-2"
      data-dieline-workflow
      data-template-state={template.kind}
      data-upload-state="unavailable"
    >
      <div className="flex flex-wrap items-start gap-x-6 gap-y-2">
        {/* Step 1 — download the template */}
        <div className="min-w-56 space-y-1">
          <p className="text-xs font-medium text-slate-700">
            {t("1 · Download the template", "١ · نزّل القالب")}
          </p>
          {template.kind === "ready" && (
            <>
              <p className="text-[11px] text-slate-500">
                {t("Template for", "قالب")} {productLabel} — {dimsLabel}
                {template.sheetWidthMm !== undefined && template.sheetHeightMm !== undefined
                  ? ` · ${t("sheet", "اللوح")} ${Math.round(template.sheetWidthMm)} × ${Math.round(template.sheetHeightMm)} mm`
                  : ""}{" "}
                · SVG
              </p>
              <Button variant="outline" size="sm" onClick={handleDownload} data-template-download>
                <Download className="h-4 w-4 mr-1" />
                {t("Download template", "تنزيل القالب")}
              </Button>
              {downloaded && (
                <p role="status" className="text-[11px] text-slate-600">
                  {t("Downloaded", "تم تنزيل")} <span className="font-medium">{downloaded}</span>
                </p>
              )}
            </>
          )}
          {template.kind === "blocked" && (
            <p role="alert" className="text-[11px] text-red-600 max-w-72">
              {template.message}
            </p>
          )}
          {template.kind === "unavailable" && (
            <p role="status" className="text-[11px] text-amber-700 max-w-72">
              {template.reason}
            </p>
          )}
        </div>

        {/* Step 2 — create the design externally */}
        <div className="min-w-48 space-y-1">
          <p className="text-xs font-medium text-slate-700">
            {t("2 · Create your design", "٢ · أنشئ تصميمك")}
          </p>
          <p className="text-[11px] text-slate-500 max-w-64 flex items-start gap-1">
            <PenTool className="h-3.5 w-3.5 mt-px shrink-0" />
            {t(
              "Design on the template in your own graphic tool, using its cut and fold lines.",
              "صمّم على القالب في أداة الرسوم الخاصة بك، باستخدام خطوط القص والطي فيه.",
            )}
          </p>
        </div>

        {/* Step 3 — upload the ready design (unavailable, honestly) */}
        <div className="min-w-56 space-y-1">
          <p className="text-xs font-medium text-slate-700">
            {t("3 · Upload your ready design", "٣ · ارفع تصميمك الجاهز")}
          </p>
          <Button variant="outline" size="sm" disabled data-upload-ready-design>
            <Upload className="h-4 w-4 mr-1" />
            {t("Upload ready design", "رفع التصميم الجاهز")}
          </Button>
          <p role="status" className="text-[11px] text-slate-500 max-w-72">
            {t(
              "Not available yet — the server cannot receive a design file for this design, so nothing can be uploaded or stored here.",
              "غير متاح بعد — لا يستطيع الخادم استقبال ملف تصميم لهذا التصميم، فلا يمكن رفع أو حفظ أي شيء هنا.",
            )}
          </p>
          {/* READY_DESIGN_UPLOAD.available is measured false on this tree;
              the constant is the single source the tests pin. */}
          <span hidden data-upload-available={READY_DESIGN_UPLOAD.available} />
        </div>
      </div>
    </div>
  )
}
