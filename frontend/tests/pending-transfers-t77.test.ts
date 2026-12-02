import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
  amountsMatch,
  removeConfirmed,
  type PendingTransfer,
} from "../lib/admin/pending-transfers.ts"

// T77 — the pending-transfers queue rules. The dialog's amount
// check compares in minor units (decimal strings become floats
// on the wire); a confirmed row leaves the list; the component
// renders both figures, the backend's refusal verbatim, and
// disables Confirm while a confirmation is in flight (source
// pins — DOM behaviour is covered by the rig screenshots).

const row = (over: Partial<PendingTransfer> = {}): PendingTransfer => ({
  orderId: "order-1",
  orderNumber: "PP-1001",
  customerName: "Rig Customer",
  amount: 4400,
  currency: "EGP",
  orderTotal: 4400,
  createdAt: "2026-11-29T10:00:00.000Z",
  reference: "bank-transfer-order-1",
  ...over,
})

test("amountsMatch: equal figures match, a mismatch does not, float dust does not flip it", () => {
  assert.equal(amountsMatch(row()), true)
  assert.equal(amountsMatch(row({ amount: 4400.01 })), false)
  assert.equal(amountsMatch(row({ amount: 0.1 + 0.2, orderTotal: 0.3 })), true)
})

test("removeConfirmed drops exactly the confirmed row", () => {
  const rows = [row(), row({ orderId: "order-2", orderNumber: "PP-1002" })]
  const after = removeConfirmed(rows, "order-1")
  assert.equal(after.length, 1)
  assert.equal(after[0].orderId, "order-2")
  assert.equal(removeConfirmed(rows, "order-9").length, 2)
})

test("the component shows both figures, the refusal verbatim, and disables in flight", () => {
  const component = readFileSync(
    new URL("../components/admin/pending-transfers.tsx", import.meta.url),
    "utf8",
  )
  assert.ok(component.includes("selected.orderTotal"), "dialog shows the order total")
  assert.ok(component.includes("selected.amount"), "dialog shows the payment amount")
  assert.ok(component.includes("amountsMatch"), "dialog runs the amount check")
  // T97: the refusal now goes through refusalText, which
  // renders the backend's own sentence (serverMessage
  // since T93) — the verbatim property this pin protects.
  assert.ok(component.includes("setError(refusalText(err))"), "backend refusal text is rendered verbatim")
  assert.ok(component.includes("disabled={submitting}"), "Confirm is disabled while in flight")
  const page = readFileSync(new URL("../app/admin/finance/page.tsx", import.meta.url), "utf8")
  assert.ok(page.includes("PendingTransfers"), "the finance page mounts the block")
  const api = readFileSync(new URL("../lib/api/payments.ts", import.meta.url), "utf8")
  assert.ok(api.includes("/admin/payments/pending"), "the list endpoint is called")
  assert.ok(api.includes("/confirm"), "the confirm endpoint is called")
})
