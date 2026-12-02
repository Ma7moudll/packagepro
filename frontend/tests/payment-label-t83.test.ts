import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { paymentStatusLabel } from "../lib/orders/projections.ts"

// T83 — the shared payment-status label. Assertions are exact
// outcomes: for each serializer payment status, the precise
// EN and AR strings the badge must show (the T79 detail-page
// wording), the cancelled-order rule, and the exact fallback
// for a value the helper does not know.

const order = (status: string, paymentStatus: string) =>
  ({ status, paymentStatus }) as never

test("each known payment status renders its exact EN and AR label", () => {
  const cases: Array<[string, string, string]> = [
    // [paymentStatus, EN, AR]
    ["pending", "Pending", "قيد الانتظار"],
    ["succeeded", "Paid", "مدفوع"],
    ["failed", "Failed", "فشل"],
    ["refunded", "Refunded", "تم الاسترداد"],
    ["processing", "Processing", "قيد المعالجة"],
  ]
  for (const [paymentStatus, en, ar] of cases) {
    assert.equal(paymentStatusLabel(order("in_production", paymentStatus), "en"), en, paymentStatus)
    assert.equal(paymentStatusLabel(order("in_production", paymentStatus), "ar"), ar, paymentStatus)
  }
})

test("a cancelled order with a pending payment reads Not required; a captured one still reads Paid", () => {
  assert.equal(paymentStatusLabel(order("cancelled", "pending"), "en"), "Not required")
  assert.equal(paymentStatusLabel(order("cancelled", "pending"), "ar"), "غير مطلوب")
  assert.equal(paymentStatusLabel(order("cancelled", "succeeded"), "en"), "Paid")
})

test("an unknown payment status renders exactly as Pending — T79's switch default, asserted as the real outcome", () => {
  // paymentStatusDisplay maps any unrecognised value to
  // "pending" (its switch default). The serializer today
  // emits only the five known values, so this is latent —
  // the T83 report flags it rather than changing T79's
  // semantics inside a wiring patch.
  assert.equal(paymentStatusLabel(order("in_production", "authorized"), "en"), "Pending")
  assert.equal(paymentStatusLabel(order("in_production", "authorized"), "ar"), "قيد الانتظار")
})

test("the detail page uses the shared labels (no second table to drift)", () => {
  // T116b (flagged update): the detail page's own inline
  // wording table is deleted — its badge renders the shared
  // paymentStatusLabel, which is also the paymentState-aware
  // label the contract requires. The no-drift property this
  // test pinned is now true by construction (one table), and
  // the assertions below pin that the inline table stays gone.
  const detail = readFileSync(
    new URL("../app/(customer)/orders/[id]/page.tsx", import.meta.url),
    "utf8",
  )
  assert.ok(detail.includes("{paymentStatusLabel(order, language)}"), "the badge uses the shared label")
  const pairs: Array<[string, string, string]> = [
    ["pending", "Pending", "قيد الانتظار"],
    ["paid", "Paid", "مدفوع"],
    ["failed", "Failed", "فشل"],
    ["refunded", "Refunded", "تم الاسترداد"],
    ["processing", "Processing", "قيد المعالجة"],
    ["not_required", "Not required", "غير مطلوب"],
  ]
  for (const [kind, en, ar] of pairs) {
    assert.ok(
      !detail.includes(`${kind}: t("${en}", "${ar}")`),
      `no inline wording returns for ${kind}`,
    )
  }
})

test("the list badge and all three billing badge branches use the shared label", () => {
  const list = readFileSync(new URL("../app/(customer)/orders/page.tsx", import.meta.url), "utf8")
  assert.ok(list.includes("{paymentStatusLabel(order, language)}"), "list badge")
  assert.ok(!list.includes("{order.paymentStatus}"), "list no longer prints the raw value")
  const billing = readFileSync(
    new URL("../app/(customer)/billing/page.tsx", import.meta.url),
    "utf8",
  )
  assert.equal(
    billing.split("paymentStatusLabel(order, language)").length - 1,
    3,
    "all three billing badge branches use the shared label",
  )
  assert.ok(!billing.includes("{payment}"), "billing no longer prints the raw value")
})
