import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
  designStatusLabel,
  shipmentStatusLabel,
  trackingEventText,
} from "../lib/orders/projections.ts"

// T87 — shipment and design-lifecycle labels. Assertions
// are exact outcomes: every backend enum value renders
// its exact EN and AR label, the design helper accepts
// the database's UPPERCASE values, unknown values fall
// back to the exact capitalised raw rendering, and a
// tracking event is translated only when its status is a
// known shipment status — carrier free text passes
// through byte-identical.

test("every ShipmentStatus value renders its exact EN and AR label", () => {
  const cases: Array<[string, string, string]> = [
    ["created", "Created", "تم الإنشاء"],
    ["label_generated", "Label Generated", "تم إنشاء ملصق الشحن"],
    ["picked_up", "Picked Up", "تم الاستلام"],
    ["in_transit", "In Transit", "في الطريق"],
    ["out_for_delivery", "Out for Delivery", "جارٍ التوصيل"],
    ["delivered", "Delivered", "تم التوصيل"],
    ["failed", "Failed", "فشل"],
  ]
  for (const [status, en, ar] of cases) {
    assert.equal(shipmentStatusLabel(status, "en"), en, status)
    assert.equal(shipmentStatusLabel(status, "ar"), ar, status)
  }
})

test("every DesignLifecycleStatus value renders its exact label, from the database's UPPERCASE or the lowercase form", () => {
  const cases: Array<[string, string, string]> = [
    ["DRAFT", "Draft", "مسودة"],
    ["SUBMITTED", "Submitted", "تم الإرسال"],
    ["IN_REVIEW", "In Review", "قيد المراجعة"],
    ["APPROVED", "Approved", "تمت الموافقة"],
    ["REJECTED", "Rejected", "مرفوض"],
    ["IN_PRODUCTION", "In Production", "قيد الإنتاج"],
  ]
  for (const [status, en, ar] of cases) {
    assert.equal(designStatusLabel(status, "en"), en, status)
    assert.equal(designStatusLabel(status, "ar"), ar, status)
    assert.equal(designStatusLabel(status.toLowerCase(), "en"), en, status.toLowerCase())
  }
})

test("unknown values fall back to the exact capitalised raw rendering, in both languages", () => {
  assert.equal(shipmentStatusLabel("held_at_customs", "en"), "Held At Customs")
  assert.equal(shipmentStatusLabel("held_at_customs", "ar"), "Held At Customs")
  assert.equal(designStatusLabel("archived", "en"), "Archived")
  assert.equal(designStatusLabel("", "en"), "")
})

test("a tracking event translates only on a known status; carrier free text is byte-identical", () => {
  assert.equal(trackingEventText({ status: "out_for_delivery" }, "ar"), "جارٍ التوصيل")
  assert.equal(trackingEventText({ status: "OUT_FOR_DELIVERY" }, "en"), "Out for Delivery")
  assert.equal(
    trackingEventText({ status: "arrived_at_facility", description: "Arrived at Cairo facility" }, "ar"),
    "arrived at facility",
  )
  assert.equal(trackingEventText({ description: "Handed to courier" }, "en"), "Handed to courier")
  assert.equal(trackingEventText({}, "en"), "")
})

test("the four raw sites from T85 use the helpers and no longer print the raw values", () => {
  const detail = readFileSync(
    new URL("../app/(customer)/orders/[id]/page.tsx", import.meta.url),
    "utf8",
  )
  assert.ok(detail.includes("{shipmentStatusLabel(shipment.status, language)}"), "shipment badge")
  assert.ok(detail.includes("{trackingEventText(ev, language)}"), "tracking events")
  assert.ok(!detail.includes('(shipment.status || "").replace'), "shipment raw render gone")
  const list = readFileSync(new URL("../app/(customer)/designs/page.tsx", import.meta.url), "utf8")
  assert.ok(list.includes('designStatusLabel(d.lifecycleStatus || d.status || "draft", language)'), "designs list badge")
  const design = readFileSync(
    new URL("../app/(customer)/designs/[id]/page.tsx", import.meta.url),
    "utf8",
  )
  assert.ok(design.includes("designStatusLabel(status, language)"), "design detail badge")
  assert.ok(!design.includes('{status.replace(/_/g, " ")}'), "design raw render gone")
})
