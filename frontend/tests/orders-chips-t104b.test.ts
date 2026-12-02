/**
 * Batch T104b tests: every order status the backend can produce
 * lands in exactly one filter chip on the customer orders list.
 *
 * Before this batch the chip list named only 6 of the 11 statuses,
 * so an order in pending_review (the state every order starts in),
 * ready_for_routing, vendor_confirmed, quality_check or
 * ready_to_ship appeared under no chip except "All" — while its
 * badge read e.g. "Pending Review" and the "Awaiting Approval"
 * chip sat at (0). The chip keys now live in projections.ts next
 * to the grouping helpers, and the chip label for a status IS the
 * badge label (orderStatusLabel), so the two can never diverge.
 */
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
  ORDER_CHIP_KEYS,
  filterChipCount,
  orderChipLabel,
  orderStatusLabel,
  ordersForFilter,
} from "../lib/orders/projections.ts"

/** Every status in backend/prisma/schema.prisma's OrderStatus enum, lifecycle order — plus PENDING_BANK_TRANSFER, the contract's paymentState key in the chip list (T116b; it groups on paymentState, not status). */
const ALL_STATUSES = [
  "pending_review",
  "PENDING_BANK_TRANSFER",
  "awaiting_approval",
  "ready_for_routing",
  "vendor_confirmed",
  "in_production",
  "quality_check",
  "ready_to_ship",
  "shipped",
  "delivered",
  "completed",
  "cancelled",
] as const

test("T104b: the pinned status-to-chip table — every status is its own chip, in lifecycle order", () => {
  assert.deepEqual([...ORDER_CHIP_KEYS], ["all", ...ALL_STATUSES])
})

test("T104b: every status lands in exactly one chip, and chip counts sum to the All count", () => {
  // T116b (contract revision): PENDING_BANK_TRANSFER is not an
  // order status — it is the projection's paymentState. Its
  // fixture therefore carries a real status (pending_review)
  // plus the paymentState, and it is asserted separately
  // below: the eleven status chips still partition the
  // orders, and the bank-transfer chip is an additional view
  // over paymentState, not a twelfth partition member.
  const STATUS_KEYS = ALL_STATUSES.filter((s) => s !== "PENDING_BANK_TRANSFER")
  const orders = [
    ...STATUS_KEYS.map((status, i) => ({ id: `o${i}`, status })),
    { id: "o-bank", status: "pending_review", paymentState: "PENDING_BANK_TRANSFER" },
  ]
  assert.equal(filterChipCount(orders, "all"), orders.length)
  let sum = 0
  for (const status of STATUS_KEYS) {
    const rows = ordersForFilter(orders, status)
    const expected = status === "pending_review" ? 2 : 1
    assert.equal(rows.length, expected, `${status} chip rows`)
    assert.equal(filterChipCount(orders, status), expected, `${status} chip count`)
    sum += filterChipCount(orders, status)
  }
  assert.equal(sum, orders.length, "the status chips partition the orders")
  const bankRows = ordersForFilter(orders, "PENDING_BANK_TRANSFER")
  assert.equal(bankRows.length, 1, "the bank chip groups on paymentState")
  assert.equal(bankRows[0].id, "o-bank")
  assert.equal(filterChipCount(orders, "PENDING_BANK_TRANSFER"), 1)
})

test("T104b: chip labels are the badge labels (both languages); existing chips keep today's text", () => {
  assert.equal(orderChipLabel("all", "en"), "All")
  assert.equal(orderChipLabel("all", "ar"), "الكل")
  for (const status of ALL_STATUSES) {
    assert.equal(orderChipLabel(status, "en"), orderStatusLabel(status, "en"), `${status} EN chip == badge`)
    assert.equal(orderChipLabel(status, "ar"), orderStatusLabel(status, "ar"), `${status} AR chip == badge`)
  }
  // The six chips that existed before keep their exact labels.
  const existing: Record<string, { en: string; ar: string }> = {
    awaiting_approval: { en: "Awaiting Approval", ar: "بانتظار الموافقة" },
    in_production: { en: "In Production", ar: "قيد الإنتاج" },
    shipped: { en: "Shipped", ar: "تم الشحن" },
    delivered: { en: "Delivered", ar: "تم التوصيل" },
    completed: { en: "Completed", ar: "مكتمل" },
    cancelled: { en: "Cancelled", ar: "ملغي" },
  }
  for (const [status, labels] of Object.entries(existing)) {
    assert.equal(orderChipLabel(status, "en"), labels.en)
    assert.equal(orderChipLabel(status, "ar"), labels.ar)
  }
  // The five new chips carry the project's own status labels — no new wording.
  assert.equal(orderChipLabel("pending_review", "en"), "Pending Review")
  assert.equal(orderChipLabel("pending_review", "ar"), "قيد المراجعة")
  assert.equal(orderChipLabel("ready_to_ship", "en"), "Ready to Ship")
})

test("T104b: the orders page builds its chips from the shared key list", () => {
  const page = readFileSync(new URL("../app/(customer)/orders/page.tsx", import.meta.url), "utf8")
  assert.match(page, /ORDER_CHIP_KEYS/)
  assert.doesNotMatch(page, /labelAr: "بانتظار الموافقة"/, "the old hard-coded chip table is gone")
})
