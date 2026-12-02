/**
 * Batch T113 — render tests for the bilingual order email
 * templates. The templates are pure functions, so these run
 * without a mail service, a database, or the network.
 *
 * NOTE (sandbox): this file ships UNRUN by the repo's vitest
 * in the T113 sandbox (the backend has no installed tree
 * there). The identical assertions were executed against the
 * real module with a Node transform-types harness — see the
 * T113 report and harness log.
 */
import { describe, it, expect } from "vitest"
import {
  renderOrderConfirmationEmail,
  renderAdminOrderNotification,
  defaultBusinessInfo,
  BUSINESS_PLACEHOLDER_TOKENS,
  type OrderEmailData,
} from "./order-email-templates"

const order: OrderEmailData = {
  orderNumber: "ORD-9001",
  createdAt: "2026-11-29T10:30:00.000Z",
  customerName: "Ahmad Mohammed",
  customerEmail: "ahmad@example.com",
  items: [
    { name: "Custom Mailer Box", quantity: 30, unitPrice: 150, totalPrice: 4500 },
    { name: "Paper Bag", quantity: 100, unitPrice: 12.5, totalPrice: 1250 },
  ],
  subtotal: 5750,
  shipping: 600,
  tax: 889,
  total: 7239,
  currency: "EGP",
  paymentMethod: "bank_transfer",
  paymentStatus: "pending",
  manualPayment: { reference: "bank-transfer-ord9001", instructions: "Transfer to the account in your order page." },
  shippingAddress: { name: "Ahmad Mohammed", phone: "+20 100 123 4567", street: "12 Nile Corniche", city: "Cairo", country: "Egypt" },
  notes: null,
}
const noTaxOrder: OrderEmailData = {
  ...order,
  orderNumber: "ORD-9002",
  tax: null,
  total: 6350,
  paymentMethod: "stripe",
  paymentStatus: "succeeded",
  manualPayment: null,
}
const biz = defaultBusinessInfo()

describe("order confirmation email (T113)", () => {
  it("EN: subject, items, totals and the VAT line when tax is carried", () => {
    const r = renderOrderConfirmationEmail(order, { language: "en", business: biz })
    expect(r.subject).toContain("ORD-9001")
    expect(r.html).toContain('dir="ltr"')
    expect(r.html).toContain("Custom Mailer Box")
    expect(r.html).toContain("VAT")
    expect(r.html).toContain("889.00 EGP")
    expect(r.text).toContain("Total: 7239.00 EGP")
  })

  it("no tax amount carried: the VAT line is absent; a card order has no transfer block", () => {
    const r = renderOrderConfirmationEmail(noTaxOrder, { language: "en", business: biz })
    expect(r.html).not.toContain("VAT")
    expect(r.text).not.toContain("VAT")
    expect(r.html).not.toContain("Transfer instructions")
  })

  it("bank-transfer orders render the reference and instructions", () => {
    const r = renderOrderConfirmationEmail(order, { language: "en", business: biz })
    expect(r.html).toContain("bank-transfer-ord9001")
    expect(r.text).toContain("Transfer instructions")
  })

  it("AR: dir=rtl, LTR runs isolated, Latin-digit date", () => {
    const r = renderOrderConfirmationEmail(order, { language: "ar", business: biz })
    expect(r.subject).toContain("تأكيد الطلب")
    expect(r.html).toContain('dir="rtl"')
    expect(r.html).toContain('<bdi dir="ltr">ORD-9001</bdi>')
    expect(r.html).toContain('<bdi dir="ltr">7239.00 EGP</bdi>')
    expect(r.html).toContain('<bdi dir="ltr">+20 100 123 4567</bdi>')
    expect(r.html).toContain('<bdi dir="ltr">29/11/2026</bdi>')
  })

  it("placeholders: every rendered TODO token is declared; no dummy data is invented", () => {
    const r = renderOrderConfirmationEmail(order, { language: "en", business: biz })
    const found = [...new Set((r.html + r.text).match(/TODO_OWNER_INPUT_[A-Z_]+/g) || [])]
    expect(found.length).toBeGreaterThanOrEqual(5)
    for (const token of found) expect(BUSINESS_PLACEHOLDER_TOKENS).toContain(token)
    expect(r.html).not.toContain("(555)")
    expect(r.html).not.toContain("123 Business St")
  })

  it("filled business + saved contact values: no token remains, contact wins", () => {
    const r = renderOrderConfirmationEmail(order, {
      language: "en",
      business: {
        legalName: "Example Packaging LLC",
        taxId: "123-456",
        address: "1 Industrial Way",
        supportEmail: "help@example.com",
        phone: "+20 200 000 0000",
        logoPath: "/logo.png",
      },
      contact: { phone: "+20 111 222 3333", email: "orders@example.com", address: "9 Palm St" },
    })
    expect(r.html + r.text).not.toMatch(/TODO_OWNER_INPUT/)
    expect(r.html).toContain("Example Packaging LLC")
    expect(r.html).toContain("+20 111 222 3333")
    expect(r.html).toContain('<img src="/logo.png"')
  })
})

describe("admin order notification (T113)", () => {
  it("order and quote subjects in both languages", () => {
    const en = renderAdminOrderNotification(order, { language: "en", business: biz, kind: "order" })
    expect(en.subject).toContain("New order received")
    const ar = renderAdminOrderNotification(order, { language: "ar", business: biz, kind: "quote" })
    expect(ar.subject).toContain("عرض سعر")
    expect(ar.html).toContain('dir="rtl"')
  })
})
