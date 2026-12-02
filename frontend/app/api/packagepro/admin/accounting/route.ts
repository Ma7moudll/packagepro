import { NextResponse } from "next/server"

// Retired mock accounting endpoint. It fabricated payment reconciliation, payouts and invoice CSVs through a mock-prisma accounting service. Accounting is served by the PackagePro backend API.
// This stays retired even in development or with the legacy mock
// override.
function gone() {
  return NextResponse.json({ success: false, error: "GONE", message: "Use the PackagePro backend API" }, { status: 410 })
}
export { gone as GET, gone as POST, gone as PUT, gone as PATCH, gone as DELETE, gone as OPTIONS, gone as HEAD }
