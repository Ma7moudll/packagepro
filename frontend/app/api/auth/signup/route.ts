import { NextRequest, NextResponse } from "next/server"
import { getBackendInternalOrigin } from "../../../../lib/server/backend-url.ts"
import { signupFailureBody } from "@/lib/auth/signup-error"

const BACKEND_URL = getBackendInternalOrigin()

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { name, email, password, role } = body

    if (!email || !password) {
      return NextResponse.json(
        { message: "Email and password are required" },
        { status: 400 }
      )
    }

    const backendRole = role === "VENDOR" || role === "VENDOR" ? "VENDOR" : "CUSTOMER"

    // Proxy the request to the backend API
    const backendResponse = await fetch(`${BACKEND_URL}/api/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email,
        password,
        name: name || '',
        role: backendRole,
      }),
    })

    const data = await backendResponse.json()

    if (!backendResponse.ok) {
      return NextResponse.json(
        signupFailureBody(data),
        { status: backendResponse.status }
      )
    }

    const userData = data.data
    return NextResponse.json(
      {
        success: true,
        message: "User created successfully",
        user: {
          id: userData.userId || userData.id,
          email: userData.email,
          name: name || userData.email.split('@')[0],
          role: backendRole === "VENDOR" ? "VENDOR" : "CUSTOMER",
        },
        tokens: userData.tokens,
      },
      { status: 201 }
    )
  } catch (error) {
    console.error("Error creating user:", error)
    return NextResponse.json(
      { message: "Internal server error" },
      { status: 500 }
    )
  }
}

