/**
 * Batch T137 — the customer-page guard decision,
 * shared through hooks/use-customer-guard.ts. This
 * is the wait-for-restore guard pattern (also used
 * for admin pages on the older line, not present on
 * this line) applied to a customer page whose rule is "any signed-in user"
 * (no role check).
 *
 * The bug this fixes: the wishlist page's mount
 * effect pushed /login whenever `user` was null,
 * without waiting for the auth provider to finish
 * restoring the stored user. Child effects run
 * before the provider's own restore effect, so the
 * push was queued on the first commit; on the
 * production build the queued navigation lands and
 * a signed-in user opening /wishlist is thrown to
 * the login page (reproduced on the base's
 * production build — see the batch report). The
 * dev server masked it.
 *
 * Decisions:
 * - "wait":     the provider is still restoring
 *               (isLoading) — never redirect yet.
 * - "allow":    loading finished and a user exists.
 * - "redirect": loading finished and there is no
 *               user — a genuinely signed-out
 *               visitor still goes to /login,
 *               exactly as today.
 */
export type CustomerGuardDecision = "wait" | "allow" | "redirect"

export function customerGuardDecision(
  isLoading: boolean,
  user: unknown,
): CustomerGuardDecision {
  if (isLoading) return "wait"
  if (!user) return "redirect"
  return "allow"
}
