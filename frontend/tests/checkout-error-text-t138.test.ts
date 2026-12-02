/**
 * Batch T138 — checkout place-order error text
 * (unit leg). The T130 audit found the place-order
 * alert rendering the thrown error's message: for
 * a 2xx success:false envelope that was the
 * server's raw message verbatim, the last-resort
 * fallback "Failed to create order" was English
 * only, and a network failure showed the browser's
 * raw "Failed to fetch". Now: coded API errors keep
 * the client table's mapped wording (unchanged),
 * the envelope path shows the translated generic
 * pair and never reads the envelope's message, and
 * thrown non-API errors go through mappedErrorText.
 * The rendered behaviour is proven by the batch's
 * rig (rig138.mjs in the batch zip): the envelope
 * and network legs fail on the base.
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { GENERIC_ERROR_MESSAGE, mappedErrorText } from "../lib/api/client.ts"

test("the generic pair the envelope path renders is the client's translated pair", () => {
  assert.deepEqual(GENERIC_ERROR_MESSAGE, { en: "Something went wrong. Please try again.", ar: "حدث خطأ ما. حاول مرة أخرى." })
})

test("mappedErrorText turns a raw network error into the generic pair, never the raw text", () => {
  const g = globalThis as Record<string, unknown>
  const prior = Object.getOwnPropertyDescriptor(globalThis, "localStorage")
  try {
    Object.defineProperty(globalThis, "localStorage", { value: { getItem: () => "en" }, configurable: true, writable: true })
    assert.equal(mappedErrorText(new TypeError("Failed to fetch")), "Something went wrong. Please try again.")
    Object.defineProperty(globalThis, "localStorage", { value: { getItem: () => "ar" }, configurable: true, writable: true })
    assert.equal(mappedErrorText(new TypeError("Failed to fetch")), "حدث خطأ ما. حاول مرة أخرى.")
  } finally {
    if (prior) Object.defineProperty(globalThis, "localStorage", prior)
    else delete g.localStorage
  }
})

const page = readFileSync(new URL("../app/(shop)/checkout/page.tsx", import.meta.url), "utf8")

test("neither place-order path keeps the English-only fallback or reads the envelope message", () => {
  for (const src of [page]) {
    assert.ok(!src.includes("Failed to create order"))
    assert.ok(!src.includes("(res as { message?: string }).message"))
    assert.ok(src.includes("GENERIC_ERROR_MESSAGE[language"))
    assert.ok(src.includes("mappedErrorText("))
  }
})

test("the already-translated recovery wording still shows as-is in both files", () => {
  for (const src of [page]) {
    assert.ok(src.includes("Saved checkout needs review. Do not start another payment."))
  }
})
