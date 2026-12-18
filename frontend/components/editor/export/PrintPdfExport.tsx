"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { FileDown, Loader2, ShieldAlert } from "lucide-react"
import { useLanguage } from "@/providers/language-provider"
import { useDesignStore } from "@/lib/editor/state/store"
import { designsApi } from "@/lib/api/designs"
import {
  requestPrintPdfExport,
  resolvePrintPdfDesignId,
  downloadPrintPdf,
} from "@/lib/editor/services/print-pdf-export"

// T203m — print-ready PDF from the server, next to the existing
// export controls. The backend endpoint
// (POST /designs/:id/export/print-pdf) generates the PDF from the
// SAVED design and returns it with the server's own print report;
// this section is its first frontend caller.
//
// Honesty rules kept from the existing exports: no manufacturing
// or certification claim is made anywhere here; every outcome is
// a distinct visible state — working, success, blocked (the
// server's own code and sentence, verbatim), failed (status +
// server code and sentence), unavailable (the service could not
// be reached — never dressed as success or as a user error), and
// no-server-id (the design has not been saved to the server yet,
// so there is nothing for the endpoint to generate from). The
// click never creates server state: identity resolution is the
// read-only session read the certified-export flow already uses.
type Phase =
  | { name: "idle" }
  | { name: "working" }
  | { name: "success"; filename: string; reportText: string }
  | { name: "blocked"; code: string; message: string }
  | { name: "failed"; status: number; code: string | null; message: string }
  | { name: "unavailable" }
  | { name: "no-server-id" }

export function PrintPdfExport() {
  const { language } = useLanguage()
  const designId = useDesignStore((s) => s.designId)
  const sessionId = useDesignStore((s) => s.sessionId)
  // The artwork-review flow records the cloud session id in
  // sessionStorage ("designSessionId") rather than the store;
  // that is a server identity too (the certified-export context
  // reads the same fallback).
  const [storedSessionId] = useState<string | null>(() => {
    try {
      return typeof sessionStorage !== "undefined"
        ? sessionStorage.getItem("designSessionId")
        : null
    } catch {
      return null
    }
  })
  const effectiveSessionId = sessionId ?? storedSessionId
  const hasIdentity = Boolean(designId || effectiveSessionId)
  const [phase, setPhase] = useState<Phase>(() =>
    hasIdentity ? { name: "idle" } : { name: "no-server-id" },
  )

  // A design saved after the dialog opened gains an identity:
  // leave the no-server-id state behind.
  useEffect(() => {
    if (hasIdentity) {
      setPhase((prev) => (prev.name === "no-server-id" ? { name: "idle" } : prev))
    }
  }, [hasIdentity])

  const t = (en: string, ar: string) => (language === "ar" ? ar : en)

  const handleGenerate = async () => {
    setPhase({ name: "working" })
    const target = await resolvePrintPdfDesignId(
      { designId, sessionId: effectiveSessionId },
      (sid) => designsApi.getSession(sid),
    )
    if (target.kind === "no-server-id") {
      setPhase({ name: "no-server-id" })
      return
    }
    if (target.kind === "unavailable") {
      setPhase({ name: "unavailable" })
      return
    }
    const result = await requestPrintPdfExport(target.designId, {})
    if (result.kind === "success") {
      downloadPrintPdf(result)
      setPhase({ name: "success", filename: result.filename, reportText: result.reportText })
    } else if (result.kind === "blocked") {
      setPhase({ name: "blocked", code: result.code, message: result.message })
    } else if (result.kind === "failed") {
      setPhase({ name: "failed", status: result.status, code: result.code, message: result.message })
    } else {
      setPhase({ name: "unavailable" })
    }
  }

  return (
    <div className="space-y-2" data-print-pdf-export data-print-pdf-state={phase.name}>
      <div className="flex items-center gap-2">
        <FileDown className="h-4 w-4 text-slate-600" />
        <span className="font-medium">{t("Print-ready PDF (server)", "PDF جاهز للطباعة (الخادم)")}</span>
      </div>
      <p className="text-xs text-muted-foreground">
        {t(
          "The server generates this PDF from the last saved version of this design and returns its print report with it. Save the design first so the PDF matches what you see.",
          "يُنشئ الخادم هذا الملف من آخر نسخة محفوظة من هذا التصميم ويعيد تقرير الطباعة الخاص به معه. احفظ التصميم أولًا حتى يطابق الملف ما تراه.",
        )}
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-full"
        onClick={handleGenerate}
        disabled={phase.name === "working" || phase.name === "no-server-id"}
        data-print-pdf-generate
      >
        {phase.name === "working" ? (
          <>
            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            {t("Generating…", "جارٍ الإنشاء…")}
          </>
        ) : (
          <>
            <FileDown className="h-4 w-4 mr-2" />
            {t("Generate print-ready PDF", "إنشاء PDF جاهز للطباعة")}
          </>
        )}
      </Button>

      {phase.name === "no-server-id" && (
        <p role="status" className="text-xs text-muted-foreground">
          {t(
            "This design has not been saved to the server yet, so there is no saved design to generate from. Use Save, then try again.",
            "لم يُحفظ هذا التصميم على الخادم بعد، فلا توجد نسخة محفوظة للإنشاء منها. استخدم الحفظ ثم حاول مرة أخرى.",
          )}
        </p>
      )}
      {phase.name === "unavailable" && (
        <p role="alert" className="text-xs text-red-600">
          {t(
            "The print service is unavailable — the server could not be reached. Your design is unchanged; try again later.",
            "خدمة الطباعة غير متاحة — تعذّر الوصول إلى الخادم. تصميمك لم يتغير؛ حاول لاحقًا.",
          )}
        </p>
      )}
      {phase.name === "blocked" && (
        <div role="alert" className="flex items-start gap-2 rounded-md bg-amber-50 p-2 text-xs text-amber-900">
          <ShieldAlert className="h-4 w-4 mt-0.5 shrink-0" />
          <div className="space-y-1">
            <p className="font-medium">{t("The server blocked this export", "منع الخادم هذا التصدير")}</p>
            <p className="font-mono text-[11px]">{phase.code}</p>
            <p>{phase.message}</p>
          </div>
        </div>
      )}
      {phase.name === "failed" && (
        <div role="alert" className="space-y-1 text-xs text-red-600">
          <p className="font-medium">
            {t("Print-ready PDF failed", "فشل إنشاء PDF الجاهز للطباعة")} (HTTP {phase.status})
          </p>
          {phase.code && <p className="font-mono text-[11px]">{phase.code}</p>}
          <p>{phase.message}</p>
        </div>
      )}
      {phase.name === "success" && (
        <div role="status" className="space-y-2 text-xs text-slate-600">
          <p>
            {t("Downloaded", "تم تنزيل")} <span className="font-medium">{phase.filename}</span>
            {t(
              " — generated by the server from the saved design.",
              " — أنشأه الخادم من التصميم المحفوظ.",
            )}
          </p>
          {phase.reportText && (
            <details>
              <summary className="cursor-pointer font-medium">
                {t("Server print report", "تقرير الطباعة من الخادم")}
              </summary>
              <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded-md bg-slate-50 p-2 text-[11px]">
                {phase.reportText}
              </pre>
            </details>
          )}
        </div>
      )}
    </div>
  )
}
