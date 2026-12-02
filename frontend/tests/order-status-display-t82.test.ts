import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { orderStatusLabel } from "../lib/orders/projections.ts"

// T82 — order-status labels. The value list is the backend
// OrderStatus enum (backend/prisma/schema.prisma:17-29). The
// EN/AR pairs are the project's own existing labels: the ten
// timeline steps (components/orders/order-timeline.tsx) plus
// cancelled from the orders list filters — pinned here so a
// label change is a deliberate edit to this table.

const EXPECTED: Record<string, { en: string; ar: string }> = {
  pending_review: { en: "Pending Review", ar: "قيد المراجعة" },
  awaiting_approval: { en: "Awaiting Approval", ar: "بانتظار الموافقة" },
  ready_for_routing: { en: "Routing to Vendor", ar: "التوجيه للمورد" },
  vendor_confirmed: { en: "Vendor Confirmed", ar: "تم تأكيد المورد" },
  in_production: { en: "In Production", ar: "قيد الإنتاج" },
  quality_check: { en: "Quality Check", ar: "فحص الجودة" },
  ready_to_ship: { en: "Ready to Ship", ar: "جاهز للشحن" },
  shipped: { en: "Shipped", ar: "تم الشحن" },
  delivered: { en: "Delivered", ar: "تم التوصيل" },
  completed: { en: "Completed", ar: "مكتمل" },
  cancelled: { en: "Cancelled", ar: "ملغي" },
}

test("every backend OrderStatus value has an EN and an AR label", () => {
  for (const [status, labels] of Object.entries(EXPECTED)) {
    assert.equal(orderStatusLabel(status, "en"), labels.en, status)
    assert.equal(orderStatusLabel(status, "ar"), labels.ar, status)
  }
})

test("the labels match the timeline's own wording for the ten steps", () => {
  const timeline = readFileSync(
    new URL("../components/orders/order-timeline.tsx", import.meta.url),
    "utf8",
  )
  for (const [status, labels] of Object.entries(EXPECTED)) {
    if (status === "cancelled") continue // the timeline has no cancelled step
    assert.ok(
      timeline.includes(`status: "${status}"`) &&
        timeline.includes(`labelEn: "${labels.en}"`) &&
        timeline.includes(`labelAr: "${labels.ar}"`),
      `timeline wording for ${status}`,
    )
  }
})

test("an unknown status falls back to the capitalised raw rendering", () => {
  assert.equal(orderStatusLabel("some_new_status", "en"), "Some New Status")
  assert.equal(orderStatusLabel("some_new_status", "ar"), "Some New Status")
  assert.equal(orderStatusLabel("", "en"), "")
})

test("the four raw badge sites use the helper", () => {
  const detail = readFileSync(
    new URL("../app/(customer)/orders/[id]/page.tsx", import.meta.url),
    "utf8",
  )
  assert.ok(detail.includes("orderStatusLabel(order.status, language)"), "detail badge")
  const list = readFileSync(new URL("../app/(customer)/orders/page.tsx", import.meta.url), "utf8")
  assert.ok(list.includes("orderStatusLabel(order.status, language)"), "list badge")
  const dashboard = readFileSync(
    new URL("../app/(customer)/dashboard/page.tsx", import.meta.url),
    "utf8",
  )
  assert.ok(dashboard.includes("orderStatusLabel(order.status, language)"), "dashboard badge")
  const approve = readFileSync(
    new URL("../app/(customer)/orders/[id]/approve/page.tsx", import.meta.url),
    "utf8",
  )
  assert.equal(
    approve.split("orderStatusLabel(").length - 1,
    2,
    "both approval-page badges use the helper",
  )
})
