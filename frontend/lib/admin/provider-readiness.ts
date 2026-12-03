// Batch T207m — pure helpers for the admin provider-readiness
// panel. Framework-free and unit-tested. The shapes mirror the
// backend report (provider-readiness.service.ts) exactly; the
// panel is read-only — nothing here formats a value for
// editing because the surface accepts no input: provider
// secrets stay in the server environment (Option 2, the
// reviewer's working assumption) and the report carries
// variable NAMES only, never values.
// Arabic strings are suggestions, not native-reviewed.

export type ProviderReadinessStatus =
  | "configured"
  | "not_configured"
  | "not_integrated"

export interface ProviderReadinessEntry {
  key: string
  label: string
  category: "email" | "shipping" | "storage" | "payments"
  status: ProviderReadinessStatus
  requiredEnv: string[]
  missingEnv: string[]
  note?: string
}

export interface ProviderReadinessReport {
  providers: ProviderReadinessEntry[]
}

export type ReadinessTone = "ready" | "missing" | "absent"

/** Badge tone per status: a configured provider is ready, a
 *  real integration missing variables is missing, and a stub
 *  that is not integrated at all is absent (env vars cannot
 *  change it). */
export function readinessTone(status: ProviderReadinessStatus): ReadinessTone {
  switch (status) {
    case "configured":
      return "ready"
    case "not_configured":
      return "missing"
    case "not_integrated":
      return "absent"
  }
}

export function describeReadinessStatus(
  status: ProviderReadinessStatus,
  language: string,
): string {
  const ar = language === "ar"
  switch (status) {
    case "configured":
      return ar ? "مُعدّ" : "Configured"
    case "not_configured":
      return ar ? "غير مُعدّ" : "Not configured"
    case "not_integrated":
      return ar ? "غير مدمج بعد" : "Not integrated"
  }
}

/** "Missing: A, B" for the entry, or null when nothing is
 *  missing. Variable names are shown verbatim — they are
 *  names, never values. */
export function missingEnvText(
  entry: ProviderReadinessEntry,
  language: string,
): string | null {
  if (entry.missingEnv.length === 0) return null
  const prefix = language === "ar" ? "المفقود:" : "Missing:"
  return `${prefix} ${entry.missingEnv.join(", ")}`
}

export function countByStatus(report: ProviderReadinessReport): {
  configured: number
  notConfigured: number
  notIntegrated: number
  total: number
} {
  const counts = { configured: 0, notConfigured: 0, notIntegrated: 0, total: 0 }
  for (const provider of report.providers) {
    counts.total += 1
    if (provider.status === "configured") counts.configured += 1
    else if (provider.status === "not_configured") counts.notConfigured += 1
    else counts.notIntegrated += 1
  }
  return counts
}
