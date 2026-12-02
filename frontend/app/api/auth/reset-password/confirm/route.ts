import { NextResponse } from "next/server"

// Retired mock password-reset confirmation. Its token Map was a
// different instance from the issuing route's and its user list started
// empty and was never populated, so it could never succeed. This stays
// retired even in development or with the legacy mock override.
function gone() {
  return NextResponse.json({ success: false, error: "GONE", message: "Use the PackagePro backend API" }, { status: 410 })
}
export { gone as GET, gone as POST, gone as PUT, gone as PATCH, gone as DELETE, gone as OPTIONS, gone as HEAD }
