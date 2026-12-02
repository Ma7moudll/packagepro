import type { Order } from "@shared/types"

/**
 * Shared Order → UI projections for the customer portal. The backend
 * serializes Prisma Decimals as strings, so numeric fields must be coerced
 * before display math (toFixed, comparisons).
 */

export function currencyOf(order: Order): string {
  return order.currency || order.payment?.currency || "EGP"
}

/**
 * Batch T104 (T103 finding F1) — the orders list's filter
 * grouping, shared by the list itself and the filter chips.
 * The chips previously counted with the SELECTED filter's key
 * instead of their own, so every chip showed the same number.
 * One grouping for both sides pins the property the customer
 * relies on: a chip's count equals the number of rows shown
 * after clicking that chip.
 */
export function ordersForFilter<T extends { status: string; paymentState?: string | null }>(orders: T[], key: string): T[] {
  if (key === "all") return orders
  // T116 (contract revision): the bank-transfer state lives
  // on the order's paymentState, not its status — its chip
  // groups on paymentState. Every other chip groups on
  // status, as before.
  if (key === "PENDING_BANK_TRANSFER")
    return orders.filter((o) => o.paymentState === "PENDING_BANK_TRANSFER")
  return orders.filter((o) => o.status === key)
}

export function filterChipCount<T extends { status: string }>(orders: T[], key: string): number {
  return ordersForFilter(orders, key).length
}

/**
 * Batch T104b — the orders list's chip keys: "all" plus EVERY
 * status in the backend's OrderStatus enum, in lifecycle order.
 * Before this batch the chip list named only six statuses, so an
 * order in pending_review (the state every order starts in),
 * ready_for_routing, vendor_confirmed, quality_check or
 * ready_to_ship appeared under no chip except "All", while its
 * badge read e.g. "Pending Review". One chip per status, labelled
 * with the status's own badge label (orderChipLabel below), keeps
 * every status reachable and the chip text equal to the badge.
 */
export const ORDER_CHIP_KEYS = [
  "all",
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

/** A chip's label: "All" for the all-chip, else the status's badge label. */
export function orderChipLabel(key: string, language: string): string {
  if (key === "all") return language === "ar" ? "الكل" : "All"
  return orderStatusLabel(key, language)
}

export function money(order: Order, value: unknown): number {
  const n = Number(value ?? 0)
  return Number.isFinite(n) ? n : 0
}

export function orderTotal(order: Order): number {
  return money(order, order.total)
}

export function subtotalOf(order: Order): number {
  return money(order, order.subtotal)
}

export function taxOf(order: Order): number {
  return money(order, order.tax)
}

/** BE authoritative field is `shippingCost`; `shipping` is the legacy alias. */
export function shippingOf(order: Order): number {
  return money(order, order.shippingCost ?? order.shipping)
}

export type ManualPaymentDisplay = "instructions" | "received" | "refunded" | "failed" | "cancelled"

export type PaymentStatusDisplay =
  | "pending"
  | "paid"
  | "failed"
  | "refunded"
  | "processing"
  | "not_required"

/**
 * T79: the display kind for an order's payment status. A
 * cancelled order whose payment never left pending reads
 * "not_required" — the backend leaves the payment row pending
 * when an order is cancelled (nothing consumes it), and showing
 * "pending" tells the customer a payment is still expected.
 * A captured payment stays "paid" even on a cancelled order:
 * the money was received, and refunding is a separate act.
 */
export function paymentStatusDisplay(order: Order): PaymentStatusDisplay {
  if (order.status === "cancelled" && order.paymentStatus === "pending") {
    return "not_required"
  }
  switch (order.paymentStatus) {
    case "succeeded":
      return "paid"
    case "failed":
      return "failed"
    case "refunded":
      return "refunded"
    case "processing":
      return "processing"
    default:
      return "pending"
  }
}

/**
 * T75: which bank-transfer block the order page shows, if any.
 * A cancelled order overrides the pending instructions (the
 * customer must not transfer for a dead order); non-manual
 * orders show nothing.
 */
export function manualPaymentDisplay(order: Order): ManualPaymentDisplay | null {
  if (!order.manualPayment) return null
  if (order.status === "cancelled") return "cancelled"
  // T116 (contract revision): the projection's paymentState
  // decides first when present; the paymentStatus switch
  // below is the fallback for orders that do not carry it.
  const state = paymentStateOf(order)
  if (state === "PAID") return "received"
  if (state === "REFUNDED") return "refunded"
  if (state === "FAILED") return "failed"
  if (state === "PENDING_BANK_TRANSFER") return "instructions"
  switch (order.paymentStatus) {
    case "succeeded":
      return "received"
    case "refunded":
      return "refunded"
    case "failed":
      return "failed"
    default:
      return "instructions"
  }
}

/** A customer can download an invoice once payment has been captured. */
export function isPaid(order: Order): boolean {
  return order.paymentStatus === "succeeded" || order.paymentStatus === "processing"
}

/** DHL number lives on the shipment projection, not on the order row. */
export function trackingNumber(order: Order): string | null {
  if (order.shipment?.dhlTrackingNumber) return order.shipment.dhlTrackingNumber
  if (order.shipment?.trackingNumber) return order.shipment.trackingNumber
  return order.trackingNumber ?? null
}

export function estimatedDelivery(order: Order): string | null {
  return order.shipment?.estimatedDeliveryDate ?? order.shipment?.estimatedDelivery ?? null
}

/** Whole days until the ETA, or null when no ETA is set. 0 = due today. */
export function daysUntilEta(order: Order): number | null {
  const eta = estimatedDelivery(order)
  if (!eta) return null
  const diff = new Date(eta).getTime() - Date.now()
  return diff <= 0 ? 0 : Math.ceil(diff / (1000 * 60 * 60 * 24))
}

export function isPayingStatus(s?: string): boolean {
  return s === "succeeded" || s === "processing"
}

export function isFailedStatus(s?: string): boolean {
  return s === "failed" || s === "refunded"
}

export interface BillingStats {
  bills: Order[]
  paidOrders: Order[]
  totalSpent: number
  currency: string
}

/**
 * Customer billing projection (P7). Ordered by recency. Cancelled orders
 * are excluded from billing records entirely — never count them, even when
 * their subtotal/fees were adjusted to zero. Total spend only counts
 * captured payments; 0.00 orders (free shipping) still appear as bills.
 */
export function billingStats(orders: Order[]): BillingStats {
  const normalize = (s?: string) => (s || "").toLowerCase()
  const bills = orders
    .filter((o) => !normalize(o.status).includes("cancel"))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
  const paidOrders = bills.filter(isPaid)
  const totalSpent = paidOrders.reduce((sum, o) => sum + orderTotal(o), 0)
  const currency = paidOrders[0] ? currencyOf(paidOrders[0]) : "EGP"
  return { bills, paidOrders, totalSpent, currency }
}

/**
 * Batch T82: the customer-facing label for an order status.
 * The EN/AR pairs are the project's own existing wording —
 * the ten OrderTimeline step labels plus "Cancelled" from
 * the orders list filters — gathered into one table so every
 * customer surface renders the same words. An unknown value
 * falls back to the capitalised raw rendering the badges
 * used before (underscores become spaces, each word
 * capitalised), in both languages: better an honest raw
 * value than a wrong label. Display only — no status data
 * is changed.
 */
export const ORDER_STATUS_LABELS: Record<string, { en: string; ar: string }> = {
  pending_review: { en: "Pending Review", ar: "قيد المراجعة" },
  // T116: the backend integration's bank-transfer state,
  // keyed by its exact name. The Arabic is a suggestion,
  // not native-reviewed.
  PENDING_BANK_TRANSFER: { en: "Pending Bank Transfer", ar: "بانتظار التحويل البنكي" },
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

/**
 * Batch T83: the shared customer-facing label for a payment
 * status, built on paymentStatusDisplay (T79). The wording
 * is the detail page's own table, gathered here so the list
 * and billing badges say exactly what the detail page says;
 * a test pins the two tables together. The table is total
 * over paymentStatusDisplay's kinds — note that helper maps
 * any unrecognised payment status to "pending" (its switch
 * default), so an unknown value renders as "Pending" here
 * too; that is T79's semantics, inherited deliberately and
 * flagged in the T83 report. Display only.
 */
export const PAYMENT_STATUS_LABELS: Record<PaymentStatusDisplay, { en: string; ar: string }> = {
  pending: { en: "Pending", ar: "قيد الانتظار" },
  paid: { en: "Paid", ar: "مدفوع" },
  failed: { en: "Failed", ar: "فشل" },
  refunded: { en: "Refunded", ar: "تم الاسترداد" },
  processing: { en: "Processing", ar: "قيد المعالجة" },
  not_required: { en: "Not required", ar: "غير مطلوب" },
}

export function paymentStatusLabel(order: Order, language: string): string {
  // T116 (contract revision): a known paymentState on the
  // projection is the more specific state and wins over the
  // paymentStatus-derived display.
  const state = paymentStateOf(order)
  if (state && PAYMENT_STATE_LABELS[state]) {
    const labels = PAYMENT_STATE_LABELS[state]
    return language === "ar" ? labels.ar : labels.en
  }
  const labels = PAYMENT_STATUS_LABELS[paymentStatusDisplay(order)]
  return language === "ar" ? labels.ar : labels.en
}

/**
 * T116 (contract revision): the order projection's
 * paymentState — PENDING_BANK_TRANSFER, PAID, REFUNDED or
 * FAILED for bank-transfer orders, null for card orders.
 * The shared Order type does not declare it yet, so it is
 * read structurally; absent or non-string means the order
 * does not carry the state. PAID/REFUNDED/FAILED reuse the
 * payment-status pairs above; the bank-transfer pair is the
 * status label's own, so badge, chip and payment row agree.
 */
export function paymentStateOf(order: Order): string | null {
  const state = (order as { paymentState?: unknown }).paymentState
  return typeof state === "string" ? state : null
}

export const PAYMENT_STATE_LABELS: Record<string, { en: string; ar: string }> = {
  PENDING_BANK_TRANSFER: ORDER_STATUS_LABELS.PENDING_BANK_TRANSFER,
  PAID: PAYMENT_STATUS_LABELS.paid,
  REFUNDED: PAYMENT_STATUS_LABELS.refunded,
  FAILED: PAYMENT_STATUS_LABELS.failed,
}

export function orderStatusLabel(status: string, language: string): string {
  const labels = ORDER_STATUS_LABELS[status]
  if (labels) return language === "ar" ? labels.ar : labels.en
  return status
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
}

/**
 * T87: shipment and design-lifecycle labels, beside the
 * T79/T82/T83 helpers. ShipmentStatus lives in the backend
 * schema (created, label_generated, picked_up, in_transit,
 * out_for_delivery, delivered, failed); the design
 * lifecycle enum is stored UPPERCASE (DRAFT, SUBMITTED,
 * IN_REVIEW, APPROVED, REJECTED, IN_PRODUCTION) alongside
 * a free-text design status, so the design helper
 * normalises case before lookup. Unknown values fall back
 * to the capitalised raw rendering, as in T82. The Arabic
 * was checked in the Dec 2, 2026 Arabic review pass;
 * delivered/failed/in-production reuse the order table's
 * wording where the meaning is the same.
 * Display only — no status data changes.
 */
export const SHIPMENT_STATUS_LABELS: Record<string, { en: string; ar: string }> = {
  created: { en: "Created", ar: "تم الإنشاء" },
  label_generated: { en: "Label Generated", ar: "تم إنشاء ملصق الشحن" },
  picked_up: { en: "Picked Up", ar: "تم الاستلام" },
  in_transit: { en: "In Transit", ar: "في الطريق" },
  out_for_delivery: { en: "Out for Delivery", ar: "جارٍ التوصيل" },
  delivered: { en: "Delivered", ar: "تم التوصيل" },
  failed: { en: "Failed", ar: "فشل" },
}

function capitalisedRaw(value: string): string {
  return value.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
}

export function shipmentStatusLabel(status: string | null | undefined, language: string): string {
  const key = (status || "").toLowerCase()
  const labels = SHIPMENT_STATUS_LABELS[key]
  if (labels) return language === "ar" ? labels.ar : labels.en
  return capitalisedRaw(status || "")
}

/**
 * One tracking-event line: translate only when the
 * event's status is a known shipment status; carrier
 * free text (and unknown statuses) render exactly as
 * before — the raw value with underscores as spaces.
 */
export function trackingEventText(
  event: { status?: string; description?: string },
  language: string,
): string {
  const key = (event.status || "").toLowerCase()
  if (key && SHIPMENT_STATUS_LABELS[key]) return shipmentStatusLabel(key, language)
  return (event.status || event.description || "").replace(/_/g, " ")
}

export const DESIGN_STATUS_LABELS: Record<string, { en: string; ar: string }> = {
  draft: { en: "Draft", ar: "مسودة" },
  submitted: { en: "Submitted", ar: "تم الإرسال" },
  in_review: { en: "In Review", ar: "قيد المراجعة" },
  approved: { en: "Approved", ar: "تمت الموافقة" },
  rejected: { en: "Rejected", ar: "مرفوض" },
  in_production: { en: "In Production", ar: "قيد الإنتاج" },
}

export function designStatusLabel(status: string | null | undefined, language: string): string {
  const key = (status || "").toLowerCase()
  const labels = DESIGN_STATUS_LABELS[key]
  if (labels) return language === "ar" ? labels.ar : labels.en
  return capitalisedRaw(status || "")
}
