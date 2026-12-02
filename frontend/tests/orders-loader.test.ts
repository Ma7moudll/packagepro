/** Behaviour tests for the orders-history loader: failure vs genuine empty vs retry recovery. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { loadAllPages } from "../lib/orders/load-all.ts"

type O = { id: string }
const page = (ids: string[], p: number, totalPages: number, total: number) => ({ success: true, data: ids.map((id) => ({ id })), pagination: { total, totalPages } })

test("genuine empty success is ok with [] (the real empty state)", async () => {
  const r = await loadAllPages<O>(async () => ({ success: true, data: [], pagination: { total: 0, totalPages: 1 } }))
  assert.deepEqual(r, { status: "ok", orders: [] })
})

test("a failure envelope on the FIRST page is failed, not empty", async () => {
  const r = await loadAllPages<O>(async () => ({ success: false }))
  assert.equal(r.status, "failed")
})

test("a success envelope with no list is failed", async () => {
  assert.equal((await loadAllPages<O>(async () => ({ success: true }))).status, "failed")
  assert.equal((await loadAllPages<O>(async () => ({ success: true, data: null }))).status, "failed")
})

test("a failure envelope on a LATER page discards the partial history", async () => {
  const calls: number[] = []
  const r = await loadAllPages<O>(async ({ page: p }) => {
    calls.push(p)
    return p === 1 ? page(["a", "b"], 1, 2, 4) : { success: false }
  })
  assert.deepEqual(calls, [1, 2])
  assert.equal(r.status, "failed")
  assert.ok(!("orders" in r))
})

test("multiple pages are concatenated in order and stop at the last page", async () => {
  const calls: number[] = []
  const r = await loadAllPages<O>(async ({ page: p }) => {
    calls.push(p)
    return page([`p${p}a`, `p${p}b`], p, 3, 6)
  })
  assert.deepEqual(calls, [1, 2, 3])
  assert.deepEqual(r, { status: "ok", orders: ["p1a", "p1b", "p2a", "p2b", "p3a", "p3b"].map((id) => ({ id })) })
})

test("a thrown error is failed (with the error kept); a 401 is unauthorized", async () => {
  const boom = new Error("net")
  const f = await loadAllPages<O>(async () => { throw boom })
  assert.equal(f.status, "failed")
  assert.equal((f as { error?: unknown }).error, boom)
  const u = await loadAllPages<O>(async () => { throw Object.assign(new Error("x"), { status: 401 }) })
  assert.deepEqual(u, { status: "unauthorized" })
  const later = await loadAllPages<O>(async ({ page: p }) => { if (p === 2) throw Object.assign(new Error("x"), { status: 401 }); return page(["a"], 1, 2, 2) })
  assert.deepEqual(later, { status: "unauthorized" })
})

test("retry recovery: the same loader fails, then succeeds on the next call", async () => {
  let attempt = 0
  const list = async () => (++attempt === 1 ? { success: false } : page(["a"], 1, 1, 1))
  assert.equal((await loadAllPages<O>(list)).status, "failed")
  assert.deepEqual(await loadAllPages<O>(list), { status: "ok", orders: [{ id: "a" }] })
})

test("malformed pagination (total without totalPages, or no pagination) is failed, never a partial 'ok'", async () => {
  assert.equal((await loadAllPages<O>(async () => ({ success: true, data: [{ id: "a" }], pagination: { total: 250 } }))).status, "failed")
  assert.equal((await loadAllPages<O>(async () => ({ success: true, data: [{ id: "a" }], pagination: { totalPages: 3 } }))).status, "failed")
  assert.equal((await loadAllPages<O>(async () => ({ success: true, data: [{ id: "a" }] }))).status, "failed")
})

test("pages exhausted before the promised total is failed (incomplete history)", async () => {
  const r = await loadAllPages<O>(async () => page(["a", "b"], 1, 1, 5))
  assert.equal(r.status, "failed")
})

test("an empty page while rows are still owed terminates as failed (no runaway loop on a huge totalPages)", async () => {
  const calls: number[] = []
  const r = await loadAllPages<O>(async ({ page: p }) => {
    calls.push(p)
    return p === 1 ? page(["a"], 1, 1000000, 100000) : { success: true, data: [], pagination: { total: 100000, totalPages: 1000000 } }
  })
  assert.equal(r.status, "failed")
  assert.deepEqual(calls, [1, 2])
})

test("exactly total rows across pages is ok even if the last page is short", async () => {
  const r = await loadAllPages<O>(async ({ page: p }) => (p === 1 ? page(["a", "b"], 1, 2, 3) : page(["c"], 2, 2, 3)))
  assert.deepEqual(r, { status: "ok", orders: ["a", "b", "c"].map((id) => ({ id })) })
})
