/**
 * Signup failure behaviour, end to end through the proxy's failure-body function
 * (used by app/api/auth/signup/route.ts) fed the REAL backend envelopes (auth.controller.ts),
 * then through the page's mapping function. The page and route themselves are not rendered here.
 * This is what the page does: POST, read data.error + data.message, show signupErrorText.
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { signupErrorText, signupFailureBody } from "../lib/auth/signup-error.ts"

async function submit(backendStatus: number, backendBody: unknown, language: "en" | "ar") {
  // Proxy step (the route handler's failure branch) then the page's mapping step.
  const data = signupFailureBody(backendBody === "NOT_JSON" ? undefined : backendBody) as { message: string; error?: string }
  return { status: backendStatus, data, text: signupErrorText(data.error, language, data.message) }
}

test("duplicate email: 409 envelope -> code survives the proxy -> translated sentence, never the server text", async () => {
  const en = await submit(409, { success: false, error: "EMAIL_ALREADY_EXISTS", message: "Email address is already registered" }, "en")
  assert.equal(en.status, 409)
  assert.equal(en.data.error, "EMAIL_ALREADY_EXISTS")
  assert.equal(en.text, "Email address is already registered")
  const ar = await submit(409, { success: false, error: "EMAIL_ALREADY_EXISTS", message: "Email address is already registered" }, "ar")
  assert.equal(ar.text, "هذا البريد الإلكتروني مسجل مسبقًا")
})

test("PASSWORD_WEAK shows the password rule in both languages", async () => {
  const body = { success: false, error: "PASSWORD_WEAK", message: "Password does not meet requirements" }
  assert.equal((await submit(400, body, "en")).text, "This password was not accepted. Use a password that is not too short or too long, with no space at the start or end.")
  assert.match((await submit(400, body, "ar")).text, /ليست قصيرة جدًا/)
})

test("PASSWORD_INVALID: a password zod issue shows the password rule, an email issue shows the email sentence", async () => {
  const pw = await submit(400, { success: false, error: "PASSWORD_INVALID", message: "Password must be at least 8 characters" }, "en")
  assert.match(pw.text, /not too short or too long/)
  const em = await submit(400, { success: false, error: "PASSWORD_INVALID", message: "Invalid email format" }, "en")
  assert.equal(em.text, "Please enter a valid email address")
  assert.equal((await submit(400, { success: false, error: "PASSWORD_INVALID", message: "Invalid email format" }, "ar")).text, "يرجى إدخال بريد إلكتروني صالح")
})

test("unknown codes, a 500, a missing code and a non-JSON body never show raw server text", async () => {
  for (const [status, body] of [
    [500, { success: false, error: "INTERNAL_ERROR", message: "Registration failed" }],
    [503, { success: false, error: "CAPTCHA_UNAVAILABLE", message: "secret internal detail xyz" }],
    [400, { message: "weird raw sentence" }],
    [502, "NOT_JSON"],
  ] as const) {
    const r = await submit(status, body, "en")
    assert.equal(r.text, "Failed to create account")
    assert.ok(!r.text.includes("xyz") && !r.text.includes("weird"))
    assert.equal((await submit(status, body, "ar")).text, "فشل إنشاء الحساب")
  }
})

test("a code with an unexpected shape is not forwarded by the proxy", async () => {
  const r = await submit(400, { success: false, error: "<script>alert(1)</script>", message: "x" }, "en")
  assert.equal(r.data.error, undefined)
})

test("password guidance states no hard-coded limits (backend limits are env-configurable)", () => {
  for (const l of ["en", "ar"]) assert.doesNotMatch(signupErrorText("PASSWORD_WEAK", l), /\d/)
})
