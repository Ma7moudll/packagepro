// Batch T98 — the admin bank-transfer details setting:
// the frontend helpers, the blocked-option message through
// the real client, and source pins for the wiring. The
// details text used here is a WORDS-ONLY fixture — no
// account number, IBAN or holder name exists in this file
// or anywhere in the source.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
  detailsSourceText,
  validateDetailsDraft,
  DETAILS_MAX_LENGTH,
} from "../lib/admin/bank-transfer-settings.ts"
import { customerErrorMessage } from "../lib/api/client.ts"

test("the source line names where the customers' text comes from, in both languages", () => {
  assert.equal(
    detailsSourceText({ savedDetails: "x", effectiveDetails: "x", source: "setting" }, "en"),
    "Saved here — this text is what customers see.",
  )
  assert.equal(
    detailsSourceText({ savedDetails: null, effectiveDetails: "x", source: "env" }, "en"),
    "Not saved here yet — the server's configured text currently applies.",
  )
  assert.equal(
    detailsSourceText({ savedDetails: null, effectiveDetails: null, source: "none" }, "en"),
    "No details configured anywhere — bank transfer is unavailable to customers.",
  )
  assert.equal(
    detailsSourceText({ savedDetails: null, effectiveDetails: null, source: "none" }, "ar"),
    "لا توجد بيانات مُعدّة في أي مكان — التحويل البنكي غير متاح للعملاء.",
  )
})

test("the draft validation mirrors the backend's length rule exactly", () => {
  assert.deepEqual(validateDetailsDraft(""), { ok: true })
  assert.deepEqual(validateDetailsDraft("x".repeat(DETAILS_MAX_LENGTH)), { ok: true })
  assert.deepEqual(validateDetailsDraft("x".repeat(DETAILS_MAX_LENGTH + 1)), {
    ok: false,
    error: "too-long",
  })
  assert.equal(DETAILS_MAX_LENGTH, 2000)
})

test("the blocked option maps to the specific bilingual message, never a placeholder", () => {
  assert.equal(
    customerErrorMessage("PAYMENT_METHOD_UNAVAILABLE", "ignored", "en"),
    "Bank transfer is not available right now. Please contact us to complete your order.",
  )
  assert.equal(
    customerErrorMessage("PAYMENT_METHOD_UNAVAILABLE", "ignored", "ar"),
    "التحويل البنكي غير متاح الآن. تواصل معنا لإتمام طلبك.",
  )
})

test("wiring: the finance page mounts the block; the block uses the API module and refusalText", () => {
  const page = readFileSync(new URL("../app/admin/finance/page.tsx", import.meta.url), "utf8")
  assert.match(page, /<BankTransferSettings \/>/)
  const block = readFileSync(
    new URL("../components/admin/bank-transfer-settings.tsx", import.meta.url),
    "utf8",
  )
  assert.match(block, /bankTransferSettingsApi/)
  assert.match(block, /refusalText\(err\)/)
  assert.match(block, /detailsSourceText\(current, language\)/)
})
