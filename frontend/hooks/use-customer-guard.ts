"use client"

/**
 * Batch T137 — the shared customer guard hook (the
 * same wait-for-restore pattern an admin guard uses
 * on the older line; no admin guard hook exists on
 * this line). The redirect to /login happens here, in one place,
 * and only after the auth provider has finished
 * restoring (see lib/auth/customer-guard.ts for
 * the decision and its tests). Pages gate their
 * own data effects on the returned decision being
 * "allow".
 */
import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { useAuth } from "@/providers/auth-provider"
import { customerGuardDecision, type CustomerGuardDecision } from "@/lib/auth/customer-guard"

export function useCustomerGuard(): CustomerGuardDecision {
  const { user, isLoading } = useAuth()
  const router = useRouter()
  const decision = customerGuardDecision(isLoading, user)

  useEffect(() => {
    if (decision === "redirect") {
      router.push("/login")
    }
  }, [decision, router])

  return decision
}
