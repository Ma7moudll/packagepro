/** Drives the REAL reset-password proxy routes and pins the UI pages' wiring.
 * Pattern follows signup-route.test.ts: real route modules with a stubbed
 * backend fetch; UI pages pinned by source inspection (bilingual states). */
import { test, before } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { register } from "node:module"

let forgotPOST: (req: Request) => Promise<Response>
let resetPOST: (req: Request) => Promise<Response>

before(async () => {
  const hook = `export async function resolve(s, c, n) {
    if (s === "next/server") return n("next/server.js", c)
    if (s.startsWith("@/")) return n(${JSON.stringify(new URL("../", import.meta.url).href)} + s.slice(2) + ".ts", c)
    return n(s, c)
  }`
  register("data:text/javascript," + encodeURIComponent(hook), import.meta.url)
  forgotPOST = (await import("../app/api/auth/forgot-password/route.ts")).POST as never
  resetPOST = (await import("../app/api/auth/reset-password/route.ts")).POST as never
})

type Backend = { ok: boolean; status: number; json: () => Promise<unknown> } | "THROW"

async function call(
  handler: (req: Request) => Promise<Response>,
  url: string,
  payload: unknown,
  backend: Backend,
) {
  const real = globalThis.fetch
  let seenBody: string | null = null
  globalThis.fetch = (async (_u: unknown, init?: { body?: string }) => {
    seenBody = init?.body ?? null
    if (backend === "THROW") throw new TypeError("fetch failed")
    return backend
  }) as never
  try {
    const res = await handler(new Request(url, { method: "POST", body: JSON.stringify(payload) }))
    return { status: res.status, body: (await res.json()) as Record<string, unknown>, seenBody }
  } finally {
    globalThis.fetch = real
  }
}

const FORGOT_URL = "http://x/api/auth/forgot-password"
const RESET_URL = "http://x/api/auth/reset-password"

// ---- forgot-password proxy ----

test("forgot-password: success forwards 200 and posts only the email", async () => {
  const r = await call(forgotPOST, FORGOT_URL, { email: "a@b.co", extra: "dropped" }, { ok: true, status: 200, json: async () => ({ success: true, message: "m" }) })
  assert.equal(r.status, 200)
  assert.equal(r.body.success, true)
  assert.deepEqual(JSON.parse(r.seenBody!), { email: "a@b.co" })
})

test("forgot-password: backend 429 envelope -> status, code and retryAfter forwarded", async () => {
  const r = await call(forgotPOST, FORGOT_URL, { email: "a@b.co" }, { ok: false, status: 429, json: async () => ({ success: false, error: "RATE_LIMIT_EXCEEDED", message: "Too many requests", retryAfter: 60 }) })
  assert.equal(r.status, 429)
  assert.equal(r.body.error, "RATE_LIMIT_EXCEEDED")
  assert.equal(r.body.retryAfter, 60)
})

test("forgot-password: missing email -> 400 and the backend is never called", async () => {
  const r = await call(forgotPOST, FORGOT_URL, {}, "THROW")
  assert.equal(r.status, 400)
  assert.equal(r.seenBody, null)
})

test("forgot-password: hostile code shape is not forwarded", async () => {
  const r = await call(forgotPOST, FORGOT_URL, { email: "a@b.co" }, { ok: false, status: 400, json: async () => ({ error: "<b>x</b>", message: "y" }) })
  assert.equal(r.status, 400)
  assert.equal(r.body.error, undefined)
})

test("forgot-password: backend unreachable -> 500 generic", async () => {
  const r = await call(forgotPOST, FORGOT_URL, { email: "a@b.co" }, "THROW")
  assert.equal(r.status, 500)
  assert.equal(r.body.message, "Internal server error")
})

// ---- reset-password proxy ----

test("reset-password: success forwards 200 and posts token + newPassword", async () => {
  const r = await call(resetPOST, RESET_URL, { token: "tok123", newPassword: "newpass123" }, { ok: true, status: 200, json: async () => ({ success: true, message: "m" }) })
  assert.equal(r.status, 200)
  assert.deepEqual(JSON.parse(r.seenBody!), { token: "tok123", newPassword: "newpass123" })
})

test("reset-password: token-invalid code forwarded with status", async () => {
  const r = await call(resetPOST, RESET_URL, { token: "tok123", newPassword: "newpass123" }, { ok: false, status: 400, json: async () => ({ success: false, error: "PASSWORD_RESET_TOKEN_INVALID", message: "Invalid token" }) })
  assert.equal(r.status, 400)
  assert.equal(r.body.error, "PASSWORD_RESET_TOKEN_INVALID")
})

test("reset-password: token-expired code forwarded with status", async () => {
  const r = await call(resetPOST, RESET_URL, { token: "tok123", newPassword: "newpass123" }, { ok: false, status: 400, json: async () => ({ success: false, error: "PASSWORD_RESET_TOKEN_EXPIRED", message: "Token expired" }) })
  assert.equal(r.status, 400)
  assert.equal(r.body.error, "PASSWORD_RESET_TOKEN_EXPIRED")
})

test("reset-password: missing token -> 400, backend never called", async () => {
  const r = await call(resetPOST, RESET_URL, { newPassword: "newpass123" }, "THROW")
  assert.equal(r.status, 400)
  assert.equal(r.seenBody, null)
})

test("reset-password: short password -> 400, backend never called", async () => {
  const r = await call(resetPOST, RESET_URL, { token: "tok123", newPassword: "short" }, "THROW")
  assert.equal(r.status, 400)
  assert.equal(r.seenBody, null)
})

test("reset-password: backend unreachable -> 500 generic", async () => {
  const r = await call(resetPOST, RESET_URL, { token: "tok123", newPassword: "newpass123" }, "THROW")
  assert.equal(r.status, 500)
  assert.equal(r.body.message, "Internal server error")
})

// ---- UI wiring pins (source-level, both languages) ----

const requestPage = readFileSync(new URL("../app/(auth)/reset-password/page.tsx", import.meta.url), "utf8")
const tokenPage = readFileSync(new URL("../app/(auth)/reset-password/[token]/page.tsx", import.meta.url), "utf8")

test("request page posts to the forgot-password proxy, not the retired mock route", () => {
  assert.ok(requestPage.includes('fetch("/api/auth/forgot-password"'), "request page must call /api/auth/forgot-password")
  assert.ok(!requestPage.includes('fetch("/api/auth/reset-password"'), "request page must not call the old mock route")
})

test("token page posts token + newPassword to the reset proxy, with no GET pre-check", () => {
  assert.ok(tokenPage.includes('fetch("/api/auth/reset-password"'), "token page must call the reset proxy")
  assert.ok(tokenPage.includes("newPassword: password"), "backend expects newPassword, not password")
  assert.ok(!tokenPage.includes("reset-password/confirm"), "retired mock confirm route must be gone")
  assert.ok(!tokenPage.includes("?token="), "no GET token pre-check: the backend has no such endpoint")
})

test("token page maps both token error codes to the bilingual invalid-link state", () => {
  assert.ok(tokenPage.includes("PASSWORD_RESET_TOKEN_INVALID"))
  assert.ok(tokenPage.includes("PASSWORD_RESET_TOKEN_EXPIRED"))
  assert.ok(tokenPage.includes("Invalid or expired link"))
  assert.ok(tokenPage.includes("الرابط غير صالح أو منتهي الصلاحية"))
})

test("both pages keep bilingual success states", () => {
  assert.ok(requestPage.includes("Email sent!") && requestPage.includes("تم إرسال البريد"))
  assert.ok(tokenPage.includes("Password changed!") && tokenPage.includes("تم تغيير كلمة المرور!"))
})
