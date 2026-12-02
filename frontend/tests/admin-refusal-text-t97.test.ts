import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { ApiClientError, customerErrorMessage } from "../lib/api/client.ts"
import { refusalText } from "../lib/admin/pending-transfers.ts"

// T97 — the admin pending-transfers confirm dialog is
// an ADMIN surface: when the backend refuses a
// confirmation, the admin needs the backend's specific
// sentence (e.g. the amount mismatch), which since T93
// lives on ApiClientError.serverMessage while .message
// carries the customer display text. refusalText picks
// the right one; the customer mapping is untouched.

test("with serverMessage present, the dialog text is the backend's specific sentence", () => {
  const err = new ApiClientError(
    409,
    "CONFLICT",
    "Something changed while you were working. Review your order and try again.",
    "Payment amount 4400 does not match the order total 4500",
  )
  assert.equal(refusalText(err), "Payment amount 4400 does not match the order total 4500")
})

test("without serverMessage, it falls back to the error's message", () => {
  const err = new ApiClientError(500, "INTERNAL_ERROR", "Something went wrong. Please try again.")
  assert.equal(refusalText(err), "Something went wrong. Please try again.")
  assert.equal(refusalText(new Error("network down")), "network down")
})

test("the customer-facing mapping from T93 is unchanged", () => {
  assert.equal(
    customerErrorMessage("CONFLICT", "Payment amount 4400 does not match the order total 4500", "en"),
    "Something changed while you were working. Review your order and try again.",
    "customers still get the mapped generic, never the admin sentence",
  )
})

test("the confirm dialog uses refusalText for its error state", () => {
  const component = readFileSync(
    new URL("../components/admin/pending-transfers.tsx", import.meta.url),
    "utf8",
  )
  assert.ok(component.includes("setError(refusalText(err))"), "the confirm catch goes through the helper")
})
