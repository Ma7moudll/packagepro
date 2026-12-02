// The cart page must not decide "signed out" until the AuthProvider has finished restoring the
// stored session (it starts with user = null, isLoading = true and restores in its mount effect).
// Pure so it can be tested without rendering. After loading, behaviour is unchanged:
// no user -> redirect to login, user -> load the cart.
export type CartAuthAction = "wait" | "redirect" | "load"

export function cartAuthAction(auth: { user: unknown; isLoading: boolean }): CartAuthAction {
  if (auth.isLoading) return "wait"
  return auth.user ? "load" : "redirect"
}
