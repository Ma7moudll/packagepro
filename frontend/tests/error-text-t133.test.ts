/**
 * Batch T133 — translated error states for the three
 * raw-text paths the T130 audit found:
 *  (1) the cart store's non-API fallback ("Failed to
 *      load cart", English-only, printed verbatim by
 *      the cart and checkout pages);
 *  (2) the signup page rendering the envelope's raw
 *      `message`;
 *  (3) the product quote panel rendering a network
 *      failure's raw browser message ("Failed to
 *      fetch").
 * The two decision helpers are unit-tested directly;
 * the page/store wiring is source-pinned (the pages
 * and the zustand store cannot be imported by the
 * Node test runner).
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { ApiClientError, mappedErrorText, GENERIC_ERROR_MESSAGE } from "../lib/api/client.ts"
import { signupErrorText } from "../lib/auth/signup-error.ts"

function withLanguage(lang: string | null, fn: () => void) {
  const g = globalThis as Record<string, unknown>
  const had = "localStorage" in g
  const prev = g.localStorage
  g.localStorage = { getItem: (k: string) => (k === "language" ? lang : null) }
  try { fn() } finally { if (had) g.localStorage = prev; else delete g.localStorage }
}

test("an ApiClientError keeps its already-mapped message", () => {
  const err = new ApiClientError(500, "INTERNAL_ERROR", "Something went wrong. Please try again.")
  assert.equal(mappedErrorText(err), "Something went wrong. Please try again.")
})

test("a network failure maps to the translated generic, never the browser's raw text", () => {
  const raw = new TypeError("Failed to fetch")
  withLanguage("en", () => assert.equal(mappedErrorText(raw), GENERIC_ERROR_MESSAGE.en))
  withLanguage("ar", () => assert.equal(mappedErrorText(raw), GENERIC_ERROR_MESSAGE.ar))
  withLanguage(null, () => assert.equal(mappedErrorText(raw), GENERIC_ERROR_MESSAGE.en))
  assert.ok(!mappedErrorText(raw).includes("Failed to fetch"))
})

test("any other thrown value also maps to the generic", () => {
  assert.equal(mappedErrorText("boom"), GENERIC_ERROR_MESSAGE.en)
  assert.equal(mappedErrorText(undefined), GENERIC_ERROR_MESSAGE.en)
})

test("signup: the already-registered code maps to its own sentence in both languages", () => {
  assert.equal(signupErrorText("EMAIL_ALREADY_EXISTS", "en"), "Email address is already registered")
  assert.equal(signupErrorText("EMAIL_ALREADY_EXISTS", "ar"), "هذا البريد الإلكتروني مسجل مسبقًا")
})

test("signup: any other code — or none — falls back to the page's existing catch-all pair", () => {
  assert.equal(signupErrorText("SOME_OTHER_CODE", "en"), "Failed to create account")
  assert.equal(signupErrorText("INTERNAL_ERROR", "ar"), "فشل إنشاء الحساب")
  assert.equal(signupErrorText(undefined, "en"), "Failed to create account")
  assert.equal(signupErrorText(null, "ar"), "فشل إنشاء الحساب")
})

const store = readFileSync(new URL("../lib/ecommerce/cart-store.ts", import.meta.url), "utf8")
const signup = readFileSync(new URL("../app/(auth)/signup/page.tsx", import.meta.url), "utf8")
const product = readFileSync(new URL("../app/(shop)/products/[id]/page.tsx", import.meta.url), "utf8")

test("the cart store routes every fallback through mappedErrorText", () => {
  assert.equal(store.split("mappedErrorText(err)").length - 1, 5)
  for (const lit of ["Failed to load cart", "Failed to add item to cart", "Failed to update cart", "Failed to remove item", "Failed to clear cart"]) {
    assert.ok(!store.includes(lit), lit)
  }
})

test("the signup page maps by code and never renders the envelope's message", () => {
  assert.ok(signup.includes("signupErrorText("))
  assert.ok(!signup.includes("data.message ||"))
})

test("the product quote panel shows the mapped message only for API errors, else the translated fallback", () => {
  assert.ok(product.includes('quoteError instanceof ApiClientError ? quoteError.message : s("priceErrorFallback")'))
  assert.ok(!product.includes("(quoteError as any)?.message"))
})
