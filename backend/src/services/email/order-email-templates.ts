/**
 * Batch T113 — bilingual order email templates as PURE render
 * functions. No sending code, no provider calls, no imports:
 * the caller (today: nothing; the email worker when it is
 * wired) passes plain data and gets { subject, html, text }
 * back, so the templates are testable without a mail service.
 *
 * Business facts that are not in the repo (legal name, tax
 * id, address, support email, phone, logo) are NEVER invented:
 * they arrive via BusinessInfo, whose default values are the
 * declared placeholder tokens in BUSINESS_PLACEHOLDER_TOKENS.
 * A token renders visibly, so a reviewer sees what is missing.
 *
 * Bank-transfer details and footer contact data already have
 * admin-editable settings (T98: getEffectiveBankTransferDetails;
 * T101: the site-contact setting). The caller passes those
 * values in; this module hardcodes none of them.
 *
 * Dates use the site's rule (the reviewer's T110b decision):
 * English "en-US", Arabic "ar-EG-u-nu-latn" (Gregorian, Latin
 * digits) — the same locales as the frontend's formatDate
 * helper, re-implemented here because the backend cannot
 * import the frontend module. Money uses the site's customer
 * convention (cart/checkout): `${amount.toFixed(2)} ${currency}`.
 *
 * Arabic strings are suggestions (marked ‡ in the T113
 * report's strings list), not native-reviewed.
 */

export type EmailLanguage = "en" | "ar"

export interface OrderEmailItem {
  name: string
  quantity: number
  unitPrice: number
  totalPrice: number
}

export interface OrderEmailData {
  orderNumber: string
  createdAt: string | Date
  customerName: string
  customerEmail: string
  items: OrderEmailItem[]
  subtotal: number
  shipping: number
  /** null when the order data carries no tax amount. */
  tax: number | null
  total: number
  currency: string
  paymentMethod: string
  paymentStatus: string
  manualPayment?: { reference: string | null; instructions: string | null } | null
  shippingAddress?: {
    name: string
    phone: string
    street: string
    city: string
    country: string
  } | null
  notes?: string | null
}

export interface BusinessInfo {
  legalName: string
  taxId: string
  address: string
  supportEmail: string
  phone: string
  logoPath: string
}

/** Every placeholder token these templates may render. */
export const BUSINESS_PLACEHOLDER_TOKENS = [
  "TODO_OWNER_INPUT_LEGAL_NAME",
  "TODO_OWNER_INPUT_TAX_ID",
  "TODO_OWNER_INPUT_ADDRESS",
  "TODO_OWNER_INPUT_SUPPORT_EMAIL",
  "TODO_OWNER_INPUT_PHONE",
  "TODO_OWNER_INPUT_LOGO_PATH",
] as const

export function defaultBusinessInfo(): BusinessInfo {
  return {
    legalName: "TODO_OWNER_INPUT_LEGAL_NAME",
    taxId: "TODO_OWNER_INPUT_TAX_ID",
    address: "TODO_OWNER_INPUT_ADDRESS",
    supportEmail: "TODO_OWNER_INPUT_SUPPORT_EMAIL",
    phone: "TODO_OWNER_INPUT_PHONE",
    logoPath: "TODO_OWNER_INPUT_LOGO_PATH",
  }
}

export interface OrderEmailOptions {
  language: EmailLanguage
  business: BusinessInfo
  /** T101 site-contact values, when saved; each field optional. */
  contact?: { phone?: string | null; email?: string | null; address?: string | null }
  /** T98 effective bank-transfer details text, when configured. */
  bankTransferDetails?: string | null
}

export interface RenderedEmail {
  subject: string
  html: string
  text: string
}

const STRINGS = {
  en: {
    confirmSubject: "Order confirmation",
    confirmHeading: "Thank you for your order",
    confirmIntro: "Your order has been received and is being reviewed. A summary is below.",
    adminOrderSubject: "New order received",
    adminQuoteSubject: "New quote request received",
    adminOrderHeading: "A new order has been placed",
    adminQuoteHeading: "A new quote request has arrived",
    orderNumber: "Order number",
    date: "Date",
    customer: "Customer",
    email: "Email",
    phone: "Phone",
    items: "Items",
    quantity: "Qty",
    unitPrice: "Unit price",
    amount: "Amount",
    subtotal: "Subtotal",
    shipping: "Shipping",
    vat: "VAT",
    total: "Total",
    paymentMethod: "Payment method",
    paymentStatus: "Payment status",
    bankTransfer: "Bank transfer",
    card: "Card",
    transferReference: "Transfer reference",
    transferInstructions: "Transfer instructions",
    deliveryAddress: "Delivery address",
    notes: "Notes",
    taxId: "Tax ID",
    supportLine: "Questions about this order? Contact us at",
    adminIntro: "Review and process it in the admin console.",
    statusPending: "Pending",
    statusPaid: "Paid",
  },
  ar: {
    confirmSubject: "تأكيد الطلب",
    confirmHeading: "شكراً لطلبك",
    confirmIntro: "تم استلام طلبك وهو قيد المراجعة الآن. ملخص الطلب أدناه.",
    adminOrderSubject: "تم استلام طلب جديد",
    adminQuoteSubject: "تم استلام طلب عرض سعر جديد",
    adminOrderHeading: "تم إنشاء طلب جديد",
    adminQuoteHeading: "وصل طلب عرض سعر جديد",
    orderNumber: "رقم الطلب",
    date: "التاريخ",
    customer: "العميل",
    email: "البريد الإلكتروني",
    phone: "الهاتف",
    items: "المنتجات",
    quantity: "الكمية",
    unitPrice: "سعر الوحدة",
    amount: "المبلغ",
    subtotal: "المجموع الفرعي",
    shipping: "الشحن",
    vat: "ضريبة القيمة المضافة",
    total: "الإجمالي",
    paymentMethod: "طريقة الدفع",
    paymentStatus: "حالة الدفع",
    bankTransfer: "تحويل بنكي",
    card: "بطاقة",
    transferReference: "مرجع التحويل",
    transferInstructions: "تعليمات التحويل",
    deliveryAddress: "عنوان التوصيل",
    notes: "ملاحظات",
    taxId: "الرقم الضريبي",
    supportLine: "أسئلة عن هذا الطلب؟ تواصل معنا على",
    adminIntro: "راجع الطلب وعالجه من لوحة التحكم.",
    statusPending: "قيد الانتظار",
    statusPaid: "مدفوع",
  },
} as const

type Strings = { [K in keyof typeof STRINGS.en]: string }

function fmtDate(value: string | Date, language: EmailLanguage): string {
  const d = value instanceof Date ? value : new Date(value)
  // The ar-EG locale embeds U+200F marks between the parts.
  // Inside the templates' isolated LTR runs those marks are
  // strong-RTL characters that reorder the digit groups
  // (measured in the T113 rig: "292026/11/"), so they are
  // stripped here — the same fix as T110c's reviews line.
  return new Intl.DateTimeFormat(language === "ar" ? "ar-EG-u-nu-latn" : "en-US").format(d).replace(/[\u200e\u200f]/g, "")
}

function fmtMoney(amount: number, currency: string): string {
  return `${amount.toFixed(2)} ${currency}`
}

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

/** An LTR run (order number, date, phone, amount) isolated in RTL text. */
function ltr(value: string): string {
  return `<bdi dir="ltr">${esc(value)}</bdi>`
}

function paymentMethodLabel(order: OrderEmailData, s: Strings): string {
  return order.paymentMethod === "bank_transfer" ? s.bankTransfer : s.card
}

function paymentStatusLabel(order: OrderEmailData, s: Strings): string {
  if (order.paymentStatus === "succeeded" || order.paymentStatus === "captured") return s.statusPaid
  if (order.paymentStatus === "pending") return s.statusPending
  return order.paymentStatus
}

interface Parts {
  subject: string
  heading: string
  intro: string
  lines: Array<[string, string]>
  itemRows: OrderEmailItem[]
  totals: Array<[string, string]>
  transfer: { reference: string | null; instructions: string | null } | null
  address: string | null
  footerContact: { phone: string; email: string; address: string }
}

function buildParts(order: OrderEmailData, opts: OrderEmailOptions, kind: "customer" | "admin-order" | "admin-quote"): Parts {
  const s: Strings = STRINGS[opts.language]
  const isCustomer = kind === "customer"
  const subject =
    kind === "customer"
      ? `${s.confirmSubject} — ${order.orderNumber}`
      : kind === "admin-order"
        ? `${s.adminOrderSubject} — ${order.orderNumber}`
        : `${s.adminQuoteSubject} — ${order.orderNumber}`
  const heading = isCustomer ? s.confirmHeading : kind === "admin-order" ? s.adminOrderHeading : s.adminQuoteHeading
  const intro = isCustomer ? s.confirmIntro : s.adminIntro
  const lines: Array<[string, string]> = [
    [s.orderNumber, order.orderNumber],
    [s.date, fmtDate(order.createdAt, opts.language)],
  ]
  if (!isCustomer || order.customerName) {
    lines.push([s.customer, order.customerName])
    lines.push([s.email, order.customerEmail])
    if (order.shippingAddress?.phone) lines.push([s.phone, order.shippingAddress.phone])
  }
  lines.push([s.paymentMethod, paymentMethodLabel(order, s)])
  lines.push([s.paymentStatus, paymentStatusLabel(order, s)])
  const totals: Array<[string, string]> = [
    [s.subtotal, fmtMoney(order.subtotal, order.currency)],
    [s.shipping, fmtMoney(order.shipping, order.currency)],
  ]
  if (order.tax !== null && order.tax !== undefined) {
    totals.push([s.vat, fmtMoney(order.tax, order.currency)])
  }
  totals.push([s.total, fmtMoney(order.total, order.currency)])
  const isTransfer = order.paymentMethod === "bank_transfer"
  const transfer = isTransfer
    ? {
        reference: order.manualPayment?.reference ?? null,
        instructions: order.manualPayment?.instructions ?? opts.bankTransferDetails ?? null,
      }
    : null
  const address = order.shippingAddress
    ? [order.shippingAddress.name, order.shippingAddress.street, order.shippingAddress.city, order.shippingAddress.country]
        .filter(Boolean)
        .join(", ")
    : null
  return {
    subject,
    heading,
    intro,
    lines,
    itemRows: order.items,
    totals,
    transfer,
    address,
    footerContact: {
      phone: opts.contact?.phone ?? opts.business.phone,
      email: opts.contact?.email ?? opts.business.supportEmail,
      address: opts.contact?.address ?? opts.business.address,
    },
  }
}

function renderHtml(order: OrderEmailData, opts: OrderEmailOptions, parts: Parts): string {
  const s: Strings = STRINGS[opts.language]
  const ar = opts.language === "ar"
  const dir = ar ? "rtl" : "ltr"
  const align = ar ? "right" : "left"
  const isLtrValue = (label: string) =>
    label === s.orderNumber || label === s.date || label === s.phone || label === s.email
  const logo = opts.business.logoPath.startsWith("TODO_OWNER_INPUT")
    ? `<div style="border:1px dashed #999;padding:8px;display:inline-block">${esc(opts.business.logoPath)}</div>`
    : `<img src="${esc(opts.business.logoPath)}" alt="${esc(opts.business.legalName)}" style="max-height:48px">`
  const itemRows = parts.itemRows
    .map(
      (item) =>
        `<tr><td style="padding:6px;border-bottom:1px solid #ddd">${esc(item.name)}</td>` +
        `<td style="padding:6px;border-bottom:1px solid #ddd">${ltr(String(item.quantity))}</td>` +
        `<td style="padding:6px;border-bottom:1px solid #ddd">${ltr(fmtMoney(item.unitPrice, order.currency))}</td>` +
        `<td style="padding:6px;border-bottom:1px solid #ddd">${ltr(fmtMoney(item.totalPrice, order.currency))}</td></tr>`,
    )
    .join("")
  const totals = parts.totals
    .map(([label, value]) => `<tr><td style="padding:4px 6px">${esc(label)}</td><td style="padding:4px 6px">${ltr(value)}</td></tr>`)
    .join("")
  const lines = parts.lines
    .map(
      ([label, value]) =>
        `<tr><td style="padding:4px 6px;color:#555">${esc(label)}</td><td style="padding:4px 6px">${isLtrValue(label) ? ltr(value) : esc(value)}</td></tr>`,
    )
    .join("")
  const transfer = parts.transfer
    ? `<h3>${esc(s.transferInstructions)}</h3>` +
      (parts.transfer.reference ? `<p>${esc(s.transferReference)}: ${ltr(parts.transfer.reference)}</p>` : "") +
      (parts.transfer.instructions ? `<p dir="auto" style="white-space:pre-line">${esc(parts.transfer.instructions)}</p>` : "")
    : ""
  const address = parts.address ? `<h3>${esc(s.deliveryAddress)}</h3><p>${esc(parts.address)}</p>` : ""
  const notes = order.notes ? `<h3>${esc(s.notes)}</h3><p>${esc(order.notes)}</p>` : ""
  return (
    `<div dir="${dir}" lang="${opts.language}" style="font-family:Arial,sans-serif;text-align:${align};max-width:640px;margin:0 auto">` +
    `<div>${logo}</div>` +
    `<h1>${esc(parts.heading)}</h1>` +
    `<p>${esc(parts.intro)}</p>` +
    `<table style="border-collapse:collapse">${lines}</table>` +
    `<h3>${esc(s.items)}</h3>` +
    `<table style="border-collapse:collapse;width:100%"><tr>` +
    `<th style="padding:6px;border-bottom:2px solid #333;text-align:${align}">${esc(s.items)}</th>` +
    `<th style="padding:6px;border-bottom:2px solid #333;text-align:${align}">${esc(s.quantity)}</th>` +
    `<th style="padding:6px;border-bottom:2px solid #333;text-align:${align}">${esc(s.unitPrice)}</th>` +
    `<th style="padding:6px;border-bottom:2px solid #333;text-align:${align}">${esc(s.amount)}</th></tr>${itemRows}</table>` +
    `<table style="border-collapse:collapse;margin-top:8px">${totals}</table>` +
    transfer +
    address +
    notes +
    `<hr><p style="color:#555">${esc(opts.business.legalName)} — ${esc(s.taxId)}: ${ltr(opts.business.taxId)}<br>` +
    `${esc(parts.footerContact.address)}<br>` +
    `${esc(s.supportLine)} ${ltr(parts.footerContact.email)} — ${ltr(parts.footerContact.phone)}</p>` +
    `</div>`
  )
}

function renderText(order: OrderEmailData, opts: OrderEmailOptions, parts: Parts): string {
  const s: Strings = STRINGS[opts.language]
  const out: string[] = [parts.heading, parts.intro, ""]
  for (const [label, value] of parts.lines) out.push(`${label}: ${value}`)
  out.push("", s.items)
  for (const item of parts.itemRows) {
    out.push(`- ${item.name} × ${item.quantity} — ${fmtMoney(item.totalPrice, order.currency)}`)
  }
  out.push("")
  for (const [label, value] of parts.totals) out.push(`${label}: ${value}`)
  if (parts.transfer) {
    out.push("", s.transferInstructions)
    if (parts.transfer.reference) out.push(`${s.transferReference}: ${parts.transfer.reference}`)
    if (parts.transfer.instructions) out.push(parts.transfer.instructions)
  }
  if (parts.address) out.push("", `${s.deliveryAddress}: ${parts.address}`)
  if (order.notes) out.push("", `${s.notes}: ${order.notes}`)
  out.push(
    "",
    `${opts.business.legalName} — ${s.taxId}: ${opts.business.taxId}`,
    parts.footerContact.address,
    `${s.supportLine} ${parts.footerContact.email} — ${parts.footerContact.phone}`,
  )
  return out.join("\n")
}

export function renderOrderConfirmationEmail(order: OrderEmailData, opts: OrderEmailOptions): RenderedEmail {
  const parts = buildParts(order, opts, "customer")
  return { subject: parts.subject, html: renderHtml(order, opts, parts), text: renderText(order, opts, parts) }
}

export function renderAdminOrderNotification(
  order: OrderEmailData,
  opts: OrderEmailOptions & { kind: "order" | "quote" },
): RenderedEmail {
  const parts = buildParts(order, opts, opts.kind === "quote" ? "admin-quote" : "admin-order")
  return { subject: parts.subject, html: renderHtml(order, opts, parts), text: renderText(order, opts, parts) }
}

/**
 * Structured content of the customer confirmation, for the backend receipt
 * PDF, so the email and the receipt cannot drift (one source of labels,
 * money and date formatting).
 */
export function buildCustomerDocument(order: OrderEmailData, opts: OrderEmailOptions) {
  const s: Strings = STRINGS[opts.language]
  const parts = buildParts(order, opts, "customer")
  return {
    ...parts,
    labels: {
      items: s.items,
      quantity: s.quantity,
      unitPrice: s.unitPrice,
      amount: s.amount,
      transferReference: s.transferReference,
      transferInstructions: s.transferInstructions,
    },
    money: (n: number) => fmtMoney(n, order.currency),
  }
}
