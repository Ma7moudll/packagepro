import { type NextRequest, NextResponse } from "next/server"
import { getBackendInternalOrigin } from "../../../../lib/server/backend-url.ts"

const BACKEND_URL = getBackendInternalOrigin()

// Machine-readable error codes look like PASSWORD_RESET_TOKEN_INVALID.
// Anything else (markup, prose, odd casing) is not a code and is not
// forwarded, mirroring the signup route's guard.
const ERROR_CODE = /^[A-Z][A-Z0-9_]{1,63}$/

// Proxy password-reset completion to the real backend
// (POST /api/auth/reset-password). The backend validates the token and sets
// the new password; this route adds no behavior of its own. The backend
// exposes no token pre-validation endpoint, so token problems surface here
// on submit as PASSWORD_RESET_TOKEN_INVALID / PASSWORD_RESET_TOKEN_EXPIRED.
export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { token, newPassword } = body

    if (!token || typeof token !== "string") {
      return NextResponse.json(
        { success: false, message: "Reset token is required" },
        { status: 400 }
      )
    }

    if (!newPassword || typeof newPassword !== "string" || newPassword.length < 8) {
      return NextResponse.json(
        { success: false, message: "Password must be at least 8 characters" },
        { status: 400 }
      )
    }

    const backendResponse = await fetch(`${BACKEND_URL}/api/auth/reset-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, newPassword }),
    })

    const data = await backendResponse.json()

    if (!backendResponse.ok) {
      return NextResponse.json(
        {
          success: false,
          // Preserve the backend error code (e.g. PASSWORD_RESET_TOKEN_INVALID,
          // PASSWORD_RESET_TOKEN_EXPIRED, PASSWORD_WEAK) so the UI can branch
          // on it instead of guessing from the message.
          error: typeof data.error === "string" && ERROR_CODE.test(data.error) ? data.error : undefined,
          message: typeof data.message === "string" ? data.message : "Failed to reset password",
        },
        { status: backendResponse.status }
      )
    }

    return NextResponse.json({ success: true, message: "Password has been reset" })
  } catch (error) {
    console.error("Error resetting password:", error)
    return NextResponse.json(
      { success: false, message: "Internal server error" },
      { status: 500 }
    )
  }
}
