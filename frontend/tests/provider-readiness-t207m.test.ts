// Batch T207m — the admin provider-readiness panel: the pure
// presentation helpers (behaviour) and the read-only wiring
// (source pins). The panel's defining invariant is that it
// accepts NO input: provider secrets live in the server
// environment (Option 2, the reviewer's working assumption),
// so the component must contain no input, form or write call
// — the pins below fail if one ever appears.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
  countByStatus,
  describeReadinessStatus,
  missingEnvText,
  readinessTone,
  type ProviderReadinessEntry,
  type ProviderReadinessReport,
} from "../lib/admin/provider-readiness.ts"

const entry = (partial: Partial<ProviderReadinessEntry>): ProviderReadinessEntry => ({
  key: "x",
  label: "X",
  category: "payments",
  status: "configured",
  requiredEnv: [],
  missingEnv: [],
  ...partial,
})

test("tone follows the status: ready / missing / absent", () => {
  assert.equal(readinessTone("configured"), "ready")
  assert.equal(readinessTone("not_configured"), "missing")
  assert.equal(readinessTone("not_integrated"), "absent")
})

test("status labels in both languages (Arabic is a suggestion)", () => {
  assert.equal(describeReadinessStatus("configured", "en"), "Configured")
  assert.equal(describeReadinessStatus("not_configured", "en"), "Not configured")
  assert.equal(describeReadinessStatus("not_integrated", "en"), "Not integrated")
  assert.equal(describeReadinessStatus("configured", "ar"), "مُعدّ")
  assert.equal(describeReadinessStatus("not_configured", "ar"), "غير مُعدّ")
  assert.equal(describeReadinessStatus("not_integrated", "ar"), "غير مدمج بعد")
})

test("missing names line lists names verbatim, or is absent when nothing is missing", () => {
  assert.equal(missingEnvText(entry({ missingEnv: [] }), "en"), null)
  assert.equal(
    missingEnvText(entry({ missingEnv: ["DHL_API_KEY", "DHL_API_SECRET"] }), "en"),
    "Missing: DHL_API_KEY, DHL_API_SECRET",
  )
  assert.equal(
    missingEnvText(entry({ missingEnv: ["SENDGRID_API_KEY"] }), "ar"),
    "المفقود: SENDGRID_API_KEY",
  )
})

test("counts split the three statuses", () => {
  const report: ProviderReadinessReport = {
    providers: [
      entry({ status: "configured" }),
      entry({ status: "configured" }),
      entry({ status: "not_configured" }),
      entry({ status: "not_integrated" }),
      entry({ status: "not_integrated" }),
    ],
  }
  assert.deepEqual(countByStatus(report), {
    configured: 2,
    notConfigured: 1,
    notIntegrated: 2,
    total: 5,
  })
})

test("wiring: the finance page mounts the panel; the panel reads through the API module", () => {
  const page = readFileSync(new URL("../app/admin/finance/page.tsx", import.meta.url), "utf8")
  assert.match(page, /<ProviderReadiness \/>/)
  const block = readFileSync(
    new URL("../components/admin/provider-readiness.tsx", import.meta.url),
    "utf8",
  )
  assert.match(block, /providerReadinessApi/)
  assert.match(block, /missingEnvText\(provider, language\)/)
  const api = readFileSync(
    new URL("../lib/api/provider-readiness.ts", import.meta.url),
    "utf8",
  )
  assert.match(api, /"\/admin\/settings\/provider-readiness"/)
})

test("read-only invariant: no input, form, button or write call in the panel or its API module", () => {
  const block = readFileSync(
    new URL("../components/admin/provider-readiness.tsx", import.meta.url),
    "utf8",
  )
  assert.doesNotMatch(block, /<input|<form|<Button|onSubmit|onClick/)
  const api = readFileSync(
    new URL("../lib/api/provider-readiness.ts", import.meta.url),
    "utf8",
  )
  assert.doesNotMatch(api, /apiPatch|apiPost|apiPut|apiDelete/)
})
