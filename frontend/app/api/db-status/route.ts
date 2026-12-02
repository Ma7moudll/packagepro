import { NextResponse } from "next/server"

// Retired mock database-status endpoint. It never probed a database —
// every value was a hard-coded literal — and nothing in the repo calls
// it. The real backend serves status instead.
// This stays retired even in development or with the legacy mock override.
function gone() {
  return NextResponse.json({ success: false, error: "GONE", message: "Use the PackagePro backend API" }, { status: 410 })
}
export { gone as GET, gone as POST, gone as PUT, gone as PATCH, gone as DELETE, gone as OPTIONS, gone as HEAD }
