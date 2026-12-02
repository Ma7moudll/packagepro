/**
 * Batch T134 — failure must not disguise itself:
 *  (1) the orders loader treated a 2xx success:false
 *      envelope as an empty account (the loop broke
 *      silently and the page rendered "No orders
 *      yet"); it now surfaces the load-failed state.
 *  (2) the home stats failure was silent (three
 *      dashes, no signal); the page now shows a
 *      visible note when no count could be obtained.
 * The predicate is unit-tested; the page wiring is
 * source-pinned (the pages cannot be imported by
 * the Node test runner) and behaviour-proven by the
 * batch's rig.
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { homeStatsUnavailable, UNAVAILABLE_STAT, buildHomeStatCounts } from "../lib/home-stats.ts"

test("all counts missing means the stats are unavailable", () => {
  assert.equal(homeStatsUnavailable({ ...UNAVAILABLE_STAT }), true)
  assert.equal(homeStatsUnavailable(buildHomeStatCounts({ success: false })), true)
  assert.equal(homeStatsUnavailable(buildHomeStatCounts(null)), true)
})

test("any obtained count — including a real zero — means the stats are not 'unavailable'", () => {
  assert.equal(homeStatsUnavailable({ completedDeals: "0", registeredFactories: null, activeTraders: null }), false)
  assert.equal(homeStatsUnavailable(buildHomeStatCounts({ success: true, stats: { completedDeals: { raw: 0 }, registeredFactories: { raw: 3 }, activeTraders: { raw: 5 } } })), false)
})

const orders = readFileSync(new URL("../app/(customer)/orders/page.tsx", import.meta.url), "utf8")
const home = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8")

test("the orders page delegates to the pure loader and maps its outcomes (behaviour is in orders-loader.test.ts)", () => {
  assert.ok(orders.includes("loadAllPages<Order>("))
  assert.ok(orders.includes('outcome.status === "unauthorized"'))
  assert.ok(orders.includes("setLoadFailed(true)"))
})

test("the orders page's load-failed state (with its retry) is what renders on failure", () => {
  assert.ok(orders.includes('{loadFailed ? ('))
  assert.ok(orders.includes('"Failed to load orders. Please try again"'))
})

test("the home page shows the unavailable note from the predicate", () => {
  assert.ok(home.includes("homeStatsUnavailable(statCounts)"))
  assert.ok(home.includes('"Counts are unavailable right now."'))
})
