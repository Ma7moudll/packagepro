import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { ApiClientError, apiGet } from "../lib/api/client.ts"
import { customerErrorMessage } from "../lib/api/client.ts"

// T93 — the one hook in the API client. Behaviour is
// asserted through the REAL client with a stubbed fetch:
// for a backend envelope {success:false, error, message},
// the thrown ApiClientError must carry the envelope's
// code (not UNKNOWN_ERROR), a customer display message
// from the mapping (never the raw ALL-CAPS token, never
// the raw server sentence for a mapped/generic code),
// and the original server sentence preserved on
// .serverMessage. T92's before-state (code UNKNOWN_ERROR,
// message === the token) is in the report.

function stubFetch(status: number, body: unknown) {
  const original = globalThis.fetch
  globalThis.fetch = (async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  })) as unknown as typeof fetch
  return () => {
    globalThis.fetch = original
  }
}

function stubLanguage(lang: string | null) {
  const g = globalThis as Record<string, unknown>
  const had = "localStorage" in g
  const prev = g.localStorage
  g.localStorage = { getItem: () => lang }
  return () => {
    if (had) g.localStorage = prev
    else delete g.localStorage
  }
}

async function thrown(body: unknown, status = 400): Promise<ApiClientError> {
  const restore = stubFetch(status, body)
  try {
    await apiGet("/anything")
  } catch (e) {
    assert.ok(e instanceof ApiClientError, "throws ApiClientError")
    return e
  } finally {
    restore()
  }
  throw new Error("apiGet did not throw")
}

test("a CONFLICT envelope yields the code, the mapped display message, and the preserved server message", async () => {
  const restoreLang = stubLanguage(null)
  try {
    const e = await thrown(
      { success: false, error: "CONFLICT", message: "Payment is pending and cannot be captured", requestId: "r1" },
      409,
    )
    assert.equal(e.status, 409)
    assert.equal(e.code, "CONFLICT")
    assert.equal(e.message, "Something changed while you were working. Review your order and try again.")
    assert.equal(e.serverMessage, "Payment is pending and cannot be captured")
  } finally {
    restoreLang()
  }
})

test("each coded row maps to its exact EN and AR display message", async () => {
  const rows: Array<[string, string, string]> = [
    ["VALIDATION_ERROR", "The submitted data was not accepted — check the fields and try again.", "لم يتم قبول البيانات المرسلة — راجع الحقول وحاول مرة أخرى."],
    ["NOT_FOUND", "This item is not available.", "هذا العنصر غير متاح."],
    ["AUTHENTICATION_ERROR", "Session expired. Please log in again.", "انتهت الجلسة. سجّل الدخول مرة أخرى."],
    ["AUTHORIZATION_ERROR", "You don't have access to do this.", "ليس لديك صلاحية لهذا الإجراء."],
    ["CAPTCHA_UNAVAILABLE", "Security verification is unavailable. Try again later or contact support.", "تعذّر التحقق الأمني. حاول لاحقًا أو تواصل مع الدعم."],
    ["INTERNAL_ERROR", "Something went wrong. Please try again.", "حدث خطأ ما. حاول مرة أخرى."],
  ]
  for (const [code, en, ar] of rows) {
    assert.equal(customerErrorMessage(code, "server sentence", "en"), en, `${code} EN`)
    assert.equal(customerErrorMessage(code, "server sentence", "ar"), ar, `${code} AR`)
    const restoreLang = stubLanguage(null)
    try {
      const e = await thrown({ success: false, error: code, message: "server sentence" }, 400)
      assert.equal(e.code, code, `${code} carried on the error`)
      assert.equal(e.message, en, `${code} through the client`)
    } finally {
      restoreLang()
    }
  }
})

test("an Arabic session gets the Arabic message through the client", async () => {
  const restoreLang = stubLanguage("ar")
  try {
    const e = await thrown({ success: false, error: "CONFLICT", message: "server sentence" }, 409)
    assert.equal(e.message, "حدث تغيير أثناء العمل. راجع طلبك وحاول مرة أخرى.")
  } finally {
    restoreLang()
  }
})

test("an unknown code yields the translated generic — never the token, never the raw sentence", async () => {
  // Batch T98 note: this test originally used the code
  // SOME_FUTURE_PROVIDER_CODE as its unknown example. T98
  // made that code a real, mapped one (the bank-transfer
  // provider's refusal), so the unknown example is now a
  // code nothing maps. The assertion's intent is unchanged.
  const e = await thrown(
    { success: false, error: "SOME_FUTURE_PROVIDER_CODE", message: "Provider fawry missing env FOO" },
    503,
  )
  assert.equal(e.code, "SOME_FUTURE_PROVIDER_CODE")
  assert.equal(e.message, "Something went wrong. Please try again.")
  assert.ok(!e.message.includes("SOME_FUTURE_PROVIDER_CODE"), "no raw token")
  assert.equal(e.serverMessage, "Provider fawry missing env FOO")
})

test("an older backend (no reason): the fixed QUOTE_REQUIRED: prefix still maps to the translated row, not the raw sentence", async () => {
  const e = await thrown(
    { success: false, error: "VALIDATION_ERROR", message: "QUOTE_REQUIRED: No product-specific rates exist for this product" },
    400,
  )
  assert.equal(e.message, "This product is priced on request. Contact us for a quote.")
  assert.equal(e.serverMessage, "QUOTE_REQUIRED: No product-specific rates exist for this product")
})

test("the auth pages' own code path is untouched: the provider still reads the raw envelope itself", () => {
  const provider = readFileSync(new URL("../providers/auth-provider.tsx", import.meta.url), "utf8")
  assert.ok(provider.includes('data?.error === "CAPTCHA_REQUIRED"'), "auth reads data.error directly")
  assert.ok(provider.includes("data.error : undefined"), "auth reason comes from the envelope, not ApiClientError")
})
