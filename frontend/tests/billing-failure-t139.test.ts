/**
 * T139: the billing page must not present a failed load as an empty account. These tests EXECUTE the
 * shared loader (lib/orders/load-all.ts, the same one the orders page uses) and the outcome->view
 * mapping the billing page renders from: first-page failure, later-page failure, retry, genuine empty,
 * 401, and that no failure ever yields zero-looking data.
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { loadAllPages, viewOfOutcome } from "../lib/orders/load-all.ts"

type O = { id: string }
const ok = (ids: string[], totalPages: number, total: number) => ({ success: true, data: ids.map((id) => ({ id })), pagination: { total, totalPages } })
const load = async (list: Parameters<typeof loadAllPages<O>>[0]) => viewOfOutcome(await loadAllPages<O>(list))

test("first-page success:false envelope is a failed view, not an empty account", async () => {
  assert.deepEqual(await load(async () => ({ success: false })), { orders: [], failed: true, redirectToLogin: false })
})

test("a later-page failure is failed and discards the partial history", async () => {
  const calls: number[] = []
  const v = await load(async ({ page }) => { calls.push(page); return page === 1 ? ok(["a", "b"], 2, 4) : { success: false } })
  assert.deepEqual(calls, [1, 2])
  assert.deepEqual(v, { orders: [], failed: true, redirectToLogin: false })
})

test("malformed pagination is failed (the old billing loop guessed 'complete')", async () => {
  assert.equal((await load(async () => ({ success: true, data: [{ id: "a" }] }))).failed, true)
  assert.equal((await load(async () => ok(["a"], 1, 5))).failed, true)
})

test("a thrown non-401 error is failed; a 401 redirects and is not shown as failed or empty data", async () => {
  assert.equal((await load(async () => { throw new Error("net") })).failed, true)
  assert.deepEqual(await load(async () => { throw Object.assign(new Error("x"), { status: 401 }) }), { orders: [], failed: false, redirectToLogin: true })
})

test("genuine empty success is NOT failed (real empty state and real zeros)", async () => {
  assert.deepEqual(await load(async () => ok([], 1, 0)), { orders: [], failed: false, redirectToLogin: false })
})

test("retry: fail then succeed on the next load gives the real orders", async () => {
  let n = 0
  const list = async () => (++n === 1 ? { success: false } : ok(["a"], 1, 1))
  assert.equal((await load(list)).failed, true)
  assert.deepEqual(await load(list), { orders: [{ id: "a" }], failed: false, redirectToLogin: false })
})

test("multi-page success concatenates every page", async () => {
  const v = await load(async ({ page }) => ok([`p${page}`], 3, 3))
  assert.deepEqual(v.orders.map((o) => o.id), ["p1", "p2", "p3"])
  assert.equal(v.failed, false)
})

// Wiring (source pins only for what a component test cannot execute here): the page renders from the
// shared loader and keeps its single failure setter, retry and dash gates.
test("billing page is wired to the shared loader, not a private pagination loop", () => {
  const billing = readFileSync(new URL("../app/(customer)/billing/page.tsx", import.meta.url), "utf8")
  assert.ok(billing.includes("loadAllPages") && billing.includes("viewOfOutcome"))
  assert.ok(!/for \(;;\)/.test(billing), "no private pagination loop")
  assert.ok(billing.includes("onClick={() => loadOrders()}"), "retry calls the loader again")
  assert.ok(billing.includes("No invoices yet"))
})
