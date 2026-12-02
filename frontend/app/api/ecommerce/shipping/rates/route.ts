import { NextResponse } from "next/server"

// Retired mock shipping-rates endpoint. It invented carrier prices
// under real carrier names (Aramex, DHL) with made-up formulas and
// presented them as live quotes. Real carrier rates come from the
// PackagePro backend API.
// This stays retired even in development or with the legacy mock
// override.
function gone() {
  return NextResponse.json({ success: false, error: "GONE", message: "Use the PackagePro backend API" }, { status: 410 })
}
export { gone as GET, gone as POST, gone as PUT, gone as PATCH, gone as DELETE, gone as OPTIONS, gone as HEAD }
