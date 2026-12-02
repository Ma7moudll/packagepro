// Cart auth hydration: /cart must not redirect to login while the AuthProvider is still restoring the
// stored session (user = null, isLoading = true on first render). Unauthenticated policy is unchanged
// once loading ends. Behaviour test of the guard + source pins that the page uses it. No browser run.
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { cartAuthAction } from "../lib/cart/cart-auth-guard.ts"

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8")
const U = { id: "1" }

test("guard: loading always waits, even with no user yet (the bug case)", () => {
  assert.equal(cartAuthAction({ user: null, isLoading: true }), "wait")
  assert.equal(cartAuthAction({ user: U, isLoading: true }), "wait")
})
test("guard: after loading, no user redirects and a user loads (policy unchanged)", () => {
  assert.equal(cartAuthAction({ user: null, isLoading: false }), "redirect")
  assert.equal(cartAuthAction({ user: U, isLoading: false }), "load")
})

test("cart page: reads isLoading, routes the effect through the guard, shows a spinner while loading", () => {
  const src = read("../app/(shop)/cart/page.tsx")
  assert.match(src, /const \{ user, isLoading: authLoading \} = useAuth\(\)/)
  assert.match(src, /cartAuthAction\(\{ user, isLoading: authLoading \}\)/)
  assert.match(src, /if \(action === "wait"\) return/)
  assert.match(src, /\[user, authLoading, refresh, router\]/)
  // the redirect is still there, and only reachable after the wait return
  const i = src.indexOf('if (action === "wait") return')
  const j = src.indexOf('router.push("/login?redirect=/cart")')
  assert.ok(i > 0 && j > i, "redirect to /login?redirect=/cart stays, after the wait check")
  // the loading spinner renders before the `!user` null return
  const k = src.indexOf("if (authLoading) {")
  const m = src.indexOf("if (!user) {\n    return null")
  assert.ok(k > 0 && m > k, "authLoading spinner precedes the !user null render")
})
