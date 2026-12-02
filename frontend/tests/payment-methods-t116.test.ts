// T116b — the checkout payment selector, revised to the
// reviewer's contract. Every fixture below is a labelled
// STUB OF THE CONTRACT: the methods list, the checkout
// responses and the order projections are the shapes the
// backend now implements; nothing here talks to a server.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
  parsePaymentMethods,
  initialPaymentMethod,
  paymentMethodName,
  paymentMethodPill,
  type PaymentMethodOption,
} from "../lib/checkout/payment-methods.ts"
import { customerErrorMessage } from "../lib/api/client.ts"
import {
  ORDER_CHIP_KEYS,
  manualPaymentDisplay,
  orderChipLabel,
  orderStatusLabel,
  paymentStateOf,
  paymentStatusLabel,
} from "../lib/orders/projections.ts"

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8")

// STUB OF THE CONTRACT: GET /checkout/payment-methods.
const METHODS_STUB = {
  success: true,
  data: [
    { key: "bank_transfer", enabled: true },
    { key: "fawry", enabled: false, reason: "not_integrated" },
    { key: "instapay", enabled: false, reason: "not_integrated" },
  ],
}

test("T116b: the methods list is parsed from the contract response, in server order", () => {
  const options = parsePaymentMethods(METHODS_STUB)
  assert.deepEqual(options.map((o) => o.key), ["bank_transfer", "fawry", "instapay"])
  assert.deepEqual(options.map((o) => o.enabled), [true, false, false])
  assert.equal(options[1].reason, "not_integrated")
  assert.deepEqual(parsePaymentMethods(METHODS_STUB.data), options, "a bare list parses the same")
  assert.deepEqual(parsePaymentMethods({ data: [{ key: "bogus", enabled: true }] }), [], "unknown keys are dropped")
  assert.deepEqual(parsePaymentMethods(null), [])
  assert.deepEqual(parsePaymentMethods({ success: false }), [])
})

test("T116b: the initial selection prefers bank transfer, and never lands on a disabled method", () => {
  const all = parsePaymentMethods(METHODS_STUB)
  assert.equal(initialPaymentMethod(all), "bank_transfer")
  const bankOff: PaymentMethodOption[] = [
    { key: "bank_transfer", enabled: false },
    { key: "fawry", enabled: false, reason: "not_integrated" },
  ]
  assert.equal(initialPaymentMethod(bankOff), null, "nothing enabled → no selection")
  assert.equal(initialPaymentMethod([]), null)
})

test("T116b: disabled entries map their reason to pill wording", () => {
  assert.equal(paymentMethodPill({ key: "fawry", enabled: false, reason: "not_integrated" }, "en"), "Coming soon")
  assert.equal(paymentMethodPill({ key: "instapay", enabled: false, reason: "not_integrated" }, "ar"), "قريبًا")
  assert.equal(paymentMethodPill({ key: "bank_transfer", enabled: false }, "en"), "Not available")
  assert.equal(paymentMethodPill({ key: "bank_transfer", enabled: true }, "en"), null)
  assert.equal(paymentMethodName("bank_transfer", "ar"), "تحويل بنكي")
})

test("T116b: a 409 PAYMENT_METHOD_UNAVAILABLE maps through the error-code table, both languages", () => {
  assert.equal(
    customerErrorMessage("PAYMENT_METHOD_UNAVAILABLE", "Provider bank_transfer missing env FOO", "en"),
    "Bank transfer is not available right now. Please contact us to complete your order.",
  )
  assert.equal(
    customerErrorMessage("PAYMENT_METHOD_UNAVAILABLE", "Provider bank_transfer missing env FOO", "ar"),
    "التحويل البنكي غير متاح الآن. تواصل معنا لإتمام طلبك.",
  )
})

test("T116b: paymentState drives the payment wording — STUB order projections of the contract", () => {
  // STUB projections: bank-transfer orders carry paymentState;
  // a card order carries null and keeps the paymentStatus path.
  const bankPending = { status: "pending_review", paymentStatus: "pending", paymentState: "PENDING_BANK_TRANSFER" } as never
  const bankPaid = { status: "pending_review", paymentStatus: "pending", paymentState: "PAID" } as never
  const bankRefunded = { status: "completed", paymentStatus: "refunded", paymentState: "REFUNDED" } as never
  const bankFailed = { status: "pending_review", paymentStatus: "failed", paymentState: "FAILED" } as never
  const card = { status: "pending_review", paymentStatus: "pending", paymentState: null } as never
  assert.equal(paymentStateOf(bankPending), "PENDING_BANK_TRANSFER")
  assert.equal(paymentStateOf(card), null)
  assert.equal(paymentStatusLabel(bankPending, "en"), "Pending Bank Transfer")
  assert.equal(paymentStatusLabel(bankPending, "ar"), "بانتظار التحويل البنكي")
  assert.equal(paymentStatusLabel(bankPaid, "en"), "Paid")
  assert.equal(paymentStatusLabel(bankPaid, "ar"), "مدفوع")
  assert.equal(paymentStatusLabel(bankRefunded, "en"), "Refunded")
  assert.equal(paymentStatusLabel(bankFailed, "en"), "Failed")
  assert.equal(paymentStatusLabel(card, "en"), "Pending", "a card order keeps the paymentStatus wording")
  assert.ok(ORDER_CHIP_KEYS.includes("PENDING_BANK_TRANSFER" as never), "the state has its chip")
  assert.equal(orderChipLabel("PENDING_BANK_TRANSFER", "en"), orderStatusLabel("PENDING_BANK_TRANSFER", "en"), "chip text equals the state label")
})

test("T116b: the order page's transfer block follows paymentState — STUB projections", () => {
  const base = { status: "pending_review", paymentStatus: "pending", manualPayment: { reference: "bank-transfer-STUB", instructions: "STUB instructions", status: "pending" } }
  assert.equal(manualPaymentDisplay({ ...base, paymentState: "PENDING_BANK_TRANSFER" } as never), "instructions")
  assert.equal(manualPaymentDisplay({ ...base, paymentState: "PAID" } as never), "received", "paymentState wins over a stale paymentStatus")
  assert.equal(manualPaymentDisplay({ ...base, paymentState: "FAILED" } as never), "failed")
  assert.equal(manualPaymentDisplay({ ...base, paymentState: null } as never), "instructions", "no paymentState → the paymentStatus path, as before")
})

test("T116b: the page builds the selector from the endpoint and sends the method on POST /checkout", () => {
  const page = read("../app/(shop)/checkout/page.tsx")
  assert.match(page, /fetchPaymentMethods/, "methods come from the endpoint, not a hardcoded list")
  assert.match(page, /initialPaymentMethod/, "the preselection follows the enabled flags")
  assert.match(page, /paymentMethod: "bank_transfer"/, "the bank placement names its method")
  assert.match(page, /language: language === "ar" \? "ar" : "en"/, "the bank placement sends the UI language (contract addition)")
  assert.doesNotMatch(page, /settings\/bank-transfer/, "the guessed settings read is gone from the page")
  const lib = read("../lib/checkout/payment-methods.ts")
  assert.match(lib, /\/checkout\/payment-methods/, "the lib reads the contract endpoint")
  assert.doesNotMatch(lib, /settings\/bank-transfer/, "the guessed settings read is gone from the lib")
  const detail = read("../app/(customer)/orders/[id]/page.tsx")
  assert.match(detail, /paymentStatusLabel\(order, language\)/, "the order page's payment badge uses the paymentState-aware label")
  const types = read("../../shared/types/index.ts")
  assert.match(types, /paymentMethod\?: "bank_transfer"/, "the shared request type carries the contract field")
  assert.match(types, /language\?: "en" \| "ar"/, "the shared request type carries the contract's language field")
})
