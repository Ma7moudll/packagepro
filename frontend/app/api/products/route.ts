import { NextResponse } from "next/server"

// Retired mock catalogue endpoint. GET served a hard-coded in-file
// product array with invented prices and POST echoed request bodies
// back as created products. This stays retired even in development or
// with the legacy mock override.
function gone() {
  return NextResponse.json({ success: false, error: "GONE", message: "Use the PackagePro backend API" }, { status: 410 })
}
export { gone as GET, gone as POST, gone as PUT, gone as PATCH, gone as DELETE, gone as OPTIONS, gone as HEAD }
