import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

// T94 — on the billing page, while the load has FAILED
// (T91's loadFailed), the two summary cards must not
// present computed-from-nothing numbers ("0.00 EGP" and
// "0") as if they were real: they show a dash. On any
// successful load — including a successful load of zero
// orders — the real numbers still show. Source pins
// over the page, in the same style as T91's tests (the
// rendered behaviour is screenshot-verified in the
// report).

const billing = readFileSync(
  new URL("../app/(customer)/billing/page.tsx", import.meta.url),
  "utf8",
)
const orders = readFileSync(
  new URL("../app/(customer)/orders/page.tsx", import.meta.url),
  "utf8",
)

test("both summary values are gated on loadFailed with a dash", () => {
  const gates = billing.match(/loadFailed \? "—"/g) ?? []
  assert.equal(gates.length, 2, "Total paid and Orders billed are both gated")
  assert.ok(
    billing.includes('loadFailed ? "—" : formatMoney(totalSpent, currency)'),
    "Total paid keeps its real computation on the success branch",
  )
  assert.ok(
    billing.includes('loadFailed ? "—" : paidOrders.length'),
    "Orders billed keeps its real count on the success branch",
  )
})

test("the dash is keyed to the failure flag only — a successful zero load still shows the real zeros", () => {
  // The gate condition is loadFailed and nothing else:
  // no orders.length / bills.length condition may sneak
  // in, or an empty-but-successful account would dash.
  assert.ok(!billing.includes('bills.length === 0 ? "—"'), "no empty-state dash")
  assert.ok(!billing.includes('orders.length === 0 ? "—"'), "no empty-state dash")
  // And the flag itself is only ever set by T91's
  // failure path (pinned in T91's tests; restated here
  // as the single setter).
  const setters = billing.match(/setLoadFailed\(true\)/g) ?? []
  assert.equal(setters.length, 1, "one failure setter, in the catch")
})

test("scope: the orders list has no summary cards and is untouched by this change", () => {
  assert.ok(!orders.includes('loadFailed ? "—"'), "no dash gating on the orders page")
})
