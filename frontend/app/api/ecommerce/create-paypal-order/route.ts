import { NextResponse } from "next/server"

// Retired mock payment-order endpoint. It fabricated a PayPal-style
// order id locally; the real provider integration existed only as
// commented-out code. This stays retired even in development or with
// the legacy mock override.
function gone() {
  return NextResponse.json({ success: false, error: "GONE", message: "Use the PackagePro backend API" }, { status: 410 })
}
export { gone as GET, gone as POST, gone as PUT, gone as PATCH, gone as DELETE, gone as OPTIONS, gone as HEAD }
