/**
 * Batch T137 — the customer guard decision (unit
 * leg). The wishlist page pushed /login from its
 * mount effect whenever `user` was null, without
 * waiting for the auth provider's restore; on the
 * production build a signed-in user opening
 * /wishlist is thrown to /login (reproduced on the
 * base — see the batch report). The decision now
 * lives in one pure function, wired by
 * hooks/use-customer-guard.ts, the same wait-for-restore
 * pattern an admin guard uses on the older line. The rendered behaviour is proven by
 * the batch's production-build race test
 * (wishlist-race-test.mjs in the batch zip): leg
 * (a) fails on the base build, both legs pass on
 * the fixed build.
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { customerGuardDecision } from "../lib/auth/customer-guard.ts"

const USER = { id: "u1", role: "CUSTOMER" }

test("while the provider is restoring, the decision is always wait — never redirect", () => {
  assert.equal(customerGuardDecision(true, null), "wait")
  assert.equal(customerGuardDecision(true, undefined), "wait")
  assert.equal(customerGuardDecision(true, USER), "wait")
})

test("loading finished with a user allows (any signed-in user — no role rule on this page)", () => {
  assert.equal(customerGuardDecision(false, USER), "allow")
  assert.equal(customerGuardDecision(false, { id: "u2", role: "ADMIN" }), "allow")
})

test("loading finished with no user still redirects — the signed-out visitor keeps today's behaviour", () => {
  assert.equal(customerGuardDecision(false, null), "redirect")
  assert.equal(customerGuardDecision(false, undefined), "redirect")
})

const hook = readFileSync(new URL("../hooks/use-customer-guard.ts", import.meta.url), "utf8")
const page = readFileSync(new URL("../app/(shop)/wishlist/page.tsx", import.meta.url), "utf8")

test("the hook pushes /login only on the redirect decision", () => {
  assert.ok(hook.includes('decision === "redirect"'))
  assert.ok(hook.includes('router.push("/login")'))
})

test("the wishlist page uses the guard and its own effect never redirects", () => {
  assert.ok(page.includes("useCustomerGuard()"))
  assert.ok(page.includes('guard !== "allow"'))
  assert.ok(!page.includes('router.push("/login")'))
})
