import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

// T91 — a failed load must render a bilingual error state
// with a retry, never the empty state (T90 finding 1).
// Page wiring is pinned exactly: the catch sets the flag
// (after the untouched 401 block), the error branch is
// rendered BEFORE the empty branch so a failure with zero
// rows shows the error, the retry calls the page's own
// loader, and the messages are the project's existing
// wording (the dashboard's pair for orders; the error
// boundary's retry label on both pages). The rig
// screenshots in the report are the rendered proof.

const orders = readFileSync(new URL("../app/(customer)/orders/page.tsx", import.meta.url), "utf8")
const billing = readFileSync(new URL("../app/(customer)/billing/page.tsx", import.meta.url), "utf8")

test("both pages track a load-failure flag and set it in the catch, after the untouched 401 block", () => {
  for (const [name, src] of [["orders", orders], ["billing", billing]] as const) {
    assert.ok(src.includes("const [loadFailed, setLoadFailed] = useState(false)"), `${name}: flag state`)
    assert.ok(src.includes("setLoadFailed(false)"), `${name}: flag cleared on a new load`)
    assert.ok(src.includes("setLoadFailed(true)"), `${name}: flag set on failure`)
    const i401 = src.indexOf('"/login?redirect=')
    const iSet = src.lastIndexOf("setLoadFailed(true)")
    assert.ok(i401 !== -1 && iSet > i401, `${name}: the failure flag is set after the 401 handling`)
  }
  // orders: the 401 handling moved into lib/orders/load-all.ts (behaviour in orders-loader.test.ts)
  assert.ok(orders.includes('outcome.status === "unauthorized"') && orders.includes('router.push("/login?redirect=/orders")'))
  // billing (T139): the 401 handling likewise moved into the shared loader; behaviour in billing-failure-t139.test.ts
  assert.ok(billing.includes("view.redirectToLogin") && billing.includes('router.push("/login?redirect=/billing")'))
})

test("the error branch renders before the empty branch, so a failed load never shows the empty state", () => {
  const oi = orders.indexOf("{loadFailed ? (")
  const oe = orders.indexOf('t("No orders yet"')
  assert.ok(oi !== -1 && oe !== -1 && oi < oe, "orders: error branch precedes the empty state")
  const bi = billing.indexOf("{loadFailed ? (")
  const be = billing.indexOf('t("No invoices yet"')
  assert.ok(bi !== -1 && be !== -1 && bi < be, "billing: error branch precedes the empty state")
})

test("the messages are the project's existing wording, and no raw error text is rendered", () => {
  assert.ok(
    orders.includes('t("Failed to load orders. Please try again", "فشل تحميل الطلبات. حاول مرة أخرى")'),
    "orders: the dashboard's exact message pair",
  )
  assert.ok(
    billing.includes('t("Failed to load billing data. Please try again", "فشل تحميل بيانات الفواتير. حاول مرة أخرى")'),
    "billing: the same pattern with the billing noun",
  )
  for (const [name, src] of [["orders", orders], ["billing", billing]] as const) {
    assert.ok(src.includes('t("Try Again", "المحاولة مرة أخرى")'), `${name}: the error boundary's retry label`)
    assert.ok(!src.includes("{error.message}"), `${name}: no raw error text rendered`)
    assert.ok(!src.includes("{error?.message}"), `${name}: no raw error text rendered`)
  }
})

test("the retry button calls each page's own loader again", () => {
  assert.ok(orders.includes("onClick={() => loadAllOrders()}"), "orders: retry reloads orders")
  assert.ok(billing.includes("onClick={() => loadOrders()}"), "billing: retry reloads billing data")
})

test("the existing empty states are unchanged", () => {
  assert.ok(orders.includes('t("No orders yet", "لا توجد طلبات")'), "orders empty heading")
  assert.ok(
    orders.includes('t("Start shopping to add your first orders", "ابدأ التسوق لإضافة طلباتك الأولى")'),
    "orders empty subtext",
  )
  assert.ok(billing.includes('t("No invoices yet", "لا توجد فواتير بعد")'), "billing empty heading")
  assert.ok(
    billing.includes('t("Your invoices and payment history will appear here.", "ستظهر فواتيرك وسجل المدفوعات هنا.")'),
    "billing empty subtext",
  )
})
