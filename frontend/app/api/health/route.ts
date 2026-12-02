import { NextResponse } from "next/server"

// Minimal liveness answer only (T160 F-14). This route previously also
// returned the process uptime, the NODE_ENV environment name, the
// package version, a services block whose database entry was set to
// "operational" by a block that never probed anything, and the raw
// error message on failure. None of that is part of a liveness answer,
// and none of it is disclosed any more. The route itself stays: PLAN.md
// names /api/health as the deployment smoke target, and a body of
// exactly { status, timestamp } discloses nothing internal.
export async function GET() {
  try {
    return NextResponse.json(
      {
        status: "healthy",
        timestamp: new Date().toISOString(),
      },
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-cache, no-store, must-revalidate",
        },
      },
    )
  } catch {
    return NextResponse.json(
      {
        status: "unhealthy",
        timestamp: new Date().toISOString(),
      },
      {
        status: 503,
        headers: {
          "Content-Type": "application/json",
        },
      },
    )
  }
}
