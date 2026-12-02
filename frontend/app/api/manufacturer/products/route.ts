import { NextResponse } from "next/server"

// Retired mock manufacturer-products endpoint. GET returned hard-coded
// demo products to anonymous callers and POST reported products created
// that were never written. This stays retired even in development or
// with the legacy mock override.
function gone() {
  return NextResponse.json({ success: false, error: "GONE", message: "Use the PackagePro backend API" }, { status: 410 })
}
export { gone as GET, gone as POST, gone as PUT, gone as PATCH, gone as DELETE, gone as OPTIONS, gone as HEAD }
