import { type NextRequest, NextResponse } from "next/server"
import { timingSafeEqual } from "node:crypto"
import { validateProductionReadiness } from "@/lib/production-checklist"

// The readiness detail names which configuration is missing, so it is
// served only to a caller presenting the configured key. The key is
// required in every NODE_ENV (no development bypass), an unset or
// empty configured key never passes, and the comparison is
// constant-time: length check, then timingSafeEqual over buffers —
// the idiom the backend file-access module already uses.
function isAuthorized(request: NextRequest): boolean {
  const configuredKey = process.env.PRODUCTION_API_KEY
  const providedKey = request.headers.get("x-api-key")
  if (!configuredKey || !providedKey) {
    return false
  }
  const expected = Buffer.from(configuredKey)
  const provided = Buffer.from(providedKey)
  return (
    expected.length === provided.length &&
    timingSafeEqual(expected, provided)
  )
}

export async function GET(request: NextRequest) {
  if (!isAuthorized(request)) {
    return NextResponse.json(
      { error: "Unauthorized" },
      {
        status: 401,
        headers: {
          "Content-Type": "application/json",
        },
      },
    )
  }

  const validation = validateProductionReadiness()

  return NextResponse.json(
    {
      ready: validation.ready,
      issues: validation.issues,
      warnings: validation.warnings,
      timestamp: new Date().toISOString(),
    },
    {
      status: validation.ready ? 200 : 400,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-cache, no-store, must-revalidate",
      },
    },
  )
}
