import { type NextRequest, NextResponse } from "next/server"
import { getBackendInternalOrigin } from "../../../../lib/server/backend-url.ts"

const BACKEND_URL = getBackendInternalOrigin()

// Machine-readable error codes look like PASSWORD_INVALID or
// RATE_LIMIT_EXCEEDED. Anything else (markup, prose, odd casing) is not a
// code and is not forwarded, mirroring the signup route's guard.
const ERROR_CODE = /^[A-Z][A-Z0-9_]{1,63}$/

// Proxy password-reset initiation to the real backend
// (POST /api/auth/forgot-password). The backend generates the token and
// sends the email; this route adds no behavior of its own.
export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { email } = body

    if (!email || typeof email !== "string") {
      return NextResponse.json(
        { success: false, message: "Email is required" },
        { status: 400 }
      )
    }

    const backendResponse = await fetch(`${BACKEND_URL}/api/auth/forgot-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    })

    const data = await backendResponse.json()

    if (!backendResponse.ok) {
      return NextResponse.json(
        {
          success: false,
          // Preserve the backend error code (e.g. RATE_LIMIT_EXCEEDED) so
          // the UI can branch on it instead of guessing from the message.
          error: typeof data.error === "string" && ERROR_CODE.test(data.error) ? data.error : undefined,
          message: typeof data.message === "string" ? data.message : "Failed to send reset link",
          ...(typeof data.retryAfter === "number" ? { retryAfter: data.retryAfter } : {}),
        },
        { status: backendResponse.status }
      )
    }

    return NextResponse.json({ success: true, message: "Password reset email sent" })
  } catch (error) {
    console.error("Error initiating password reset:", error)
    return NextResponse.json(
      { success: false, message: "Internal server error" },
      { status: 500 }
    )
  }
}
