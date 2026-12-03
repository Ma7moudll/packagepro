"use client"

// Batch T207m — the admin provider-readiness block, mounted
// on the finance page under the settings blocks. Working
// assumption (the reviewer's, pending confirmation): Option 2
// — provider secrets stay in the server environment / secret
// store; this panel shows READINESS ONLY. It is a read-only
// surface by design: no inputs, no forms, no save action. The
// backend report carries the NAMES of missing variables and
// never a value, so nothing secret can be rendered here.
// Bilingual via the admin pages' pattern; Arabic strings are
// suggestions, not native-reviewed.

import { useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Loader2 } from "lucide-react"
import { useLanguage } from "@/providers/language-provider"
import { providerReadinessApi } from "@/lib/api/provider-readiness"
import {
  countByStatus,
  describeReadinessStatus,
  missingEnvText,
  readinessTone,
  type ProviderReadinessReport,
} from "@/lib/admin/provider-readiness"

const TONE_CLASSES: Record<string, string> = {
  ready: "border-emerald-300 bg-emerald-50 text-emerald-700",
  missing: "border-amber-300 bg-amber-50 text-amber-700",
  absent: "border-slate-300 bg-slate-50 text-slate-500",
}

export function ProviderReadiness() {
  const { language } = useLanguage()
  const t = (en: string, ar: string) => (language === "ar" ? ar : en)
  const [report, setReport] = useState<ProviderReadinessReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    providerReadinessApi
      .get()
      .then((res) => {
        if (cancelled || !res.data) return
        setReport(res.data)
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

  const counts = report ? countByStatus(report) : null

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t("Provider readiness", "جاهزية المزودين")}</CardTitle>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
          </div>
        ) : loadError ? (
          <p className="text-sm text-red-600">{loadError}</p>
        ) : report ? (
          <div className="space-y-4">
            <p className="text-sm text-slate-500">
              {t(
                "Providers are configured with server environment variables. This panel only reports readiness — it never shows a value and accepts none.",
                "تُعدّ المزودات بمتغيرات بيئة الخادم. تعرض هذه اللوحة الجاهزية فقط — لا تُظهر أي قيمة ولا تقبل أي قيمة.",
              )}
            </p>
            {counts && (
              <p className="text-sm text-slate-600">
                {t(
                  `${counts.configured} of ${counts.total} configured · ${counts.notConfigured} not configured · ${counts.notIntegrated} not integrated`,
                  `${counts.configured} من ${counts.total} مُعدّ · ${counts.notConfigured} غير مُعدّ · ${counts.notIntegrated} غير مدمج بعد`,
                )}
              </p>
            )}
            <div className="divide-y rounded-lg border">
              {report.providers.map((provider) => {
                const missing = missingEnvText(provider, language)
                return (
                  <div key={provider.key} className="px-3 py-2">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-medium text-slate-700">{provider.label}</span>
                      <Badge
                        variant="outline"
                        className={TONE_CLASSES[readinessTone(provider.status)]}
                      >
                        {describeReadinessStatus(provider.status, language)}
                      </Badge>
                    </div>
                    {missing && (
                      <p className="mt-1 font-mono text-xs text-amber-700">{missing}</p>
                    )}
                    {provider.note && (
                      <p className="mt-1 text-xs text-slate-500">{provider.note}</p>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
