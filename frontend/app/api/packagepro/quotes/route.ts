import { NextResponse } from "next/server"

// Retired legacy quotes endpoint. It proxied the backend pricing
// endpoint without forwarding any caller credential and, on any
// failure, silently fell back to a fabricated price (quantity x 10
// EGP) presented as a genuine quote with a 7-day validity. Pricing is
// served by the real backend API. This stays retired even in
// development or with the legacy mock override.
function gone() {
  return NextResponse.json({ success: false, error: "GONE", message: "Use the PackagePro backend API" }, { status: 410 })
}
export { gone as GET, gone as POST, gone as PUT, gone as PATCH, gone as DELETE, gone as OPTIONS, gone as HEAD }
