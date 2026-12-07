import { apiGet, apiPatch, apiPost } from "./client"

// Batch T211m — roadmap step 2 (T205m §5.3.2): the managed-
// sourcing quote lifecycle endpoints. Two audiences, two view
// shapes, kept in one module because they are one lifecycle:
//  - the customer calls (quotesApi) return the CUSTOMER
//    projection — a quote there carries only its composed
//    unit/total price, currency, validity and status; no cost
//    line, margin or internal note exists in these types;
//  - the admin calls (adminQuotesApi) return the admin view,
//    which additionally carries the composition internals and
//    the internal notes, for the review queue only.

export type QuoteRequestStatus =
  | "REQUESTED"
  | "IN_REVIEW"
  | "SOURCING"
  | "QUOTED"
  | "ACCEPTED"
  | "DECLINED"
  | "EXPIRED"

export type QuoteStatus = "DRAFT" | "ISSUED" | "ACCEPTED" | "DECLINED" | "EXPIRED"

export interface QuotePaymentTermsView {
  depositRequired: number
  depositBasis: "percent_of_total" | "fixed_amount"
  depositPercent: number | null
  currency: string
  note: string | null
}

export interface QuoteCustomerView {
  id: string
  unitPrice: number
  totalPrice: number
  currency: string
  validUntil: string
  status: QuoteStatus
  issuedAt: string | null
  respondedAt: string | null
  paymentTerms: QuotePaymentTermsView | null
}

export interface QuoteRequestCustomerView {
  id: string
  productId: string | null
  productSlug: string | null
  designId: string | null
  sessionId: string | null
  quantity: number
  configuration: Record<string, unknown>
  note: string | null
  status: QuoteRequestStatus
  createdAt: string
  updatedAt: string
  quote: QuoteCustomerView | null
}

export interface CreateQuoteRequestBody {
  productId?: string | null
  productSlug?: string | null
  designId?: string | null
  sessionId?: string | null
  quantity: number
  configuration: Record<string, unknown>
  note?: string | null
}

export interface QuoteLineItem {
  label: string
  quantity: number
  unitCost: number
}

export interface QuoteAdminView extends QuoteCustomerView {
  paymentTermsSetById: string | null
  lineItems: QuoteLineItem[]
  marginRate: number
  subtotal: number
  marginAmount: number
  createdAt: string
}

export interface QuoteRequestAdminView extends Omit<QuoteRequestCustomerView, "quote"> {
  userId: string
  customerId: string | null
  customerEmail: string | null
  internalNotes: string | null
  quotes: QuoteAdminView[]
}

export interface ComposeQuotePaymentTermsBody {
  basis: "percent_of_total" | "fixed_amount"
  percent?: number
  fixedAmount?: number
  note?: string | null
}

export interface ComposeQuoteBody {
  lineItems: QuoteLineItem[]
  marginRate: number
  validUntil: string
  paymentTerms?: ComposeQuotePaymentTermsBody | null
}

export interface QuoteListPagination {
  page: number
  limit: number
  total: number
  totalPages: number
}

export const quotesApi = {
  create: (body: CreateQuoteRequestBody) =>
    apiPost<QuoteRequestCustomerView>("/quotes/requests", body),
  listMine: (params?: { page?: number; limit?: number }) =>
    apiGet<QuoteRequestCustomerView[]>("/quotes/requests", {
      ...(params?.page ? { page: String(params.page) } : {}),
      ...(params?.limit ? { limit: String(params.limit) } : {}),
    }),
  getMine: (id: string) => apiGet<QuoteRequestCustomerView>(`/quotes/requests/${id}`),
  accept: (id: string) => apiPost<QuoteRequestCustomerView>(`/quotes/requests/${id}/accept`),
  decline: (id: string) => apiPost<QuoteRequestCustomerView>(`/quotes/requests/${id}/decline`),
}

export const adminQuotesApi = {
  list: (params?: { status?: QuoteRequestStatus; page?: number; limit?: number }) =>
    apiGet<QuoteRequestAdminView[]>("/admin/quote-requests", {
      ...(params?.status ? { status: params.status } : {}),
      ...(params?.page ? { page: String(params.page) } : {}),
      ...(params?.limit ? { limit: String(params.limit) } : {}),
    }),
  get: (id: string) => apiGet<QuoteRequestAdminView>(`/admin/quote-requests/${id}`),
  beginReview: (id: string) => apiPost<QuoteRequestAdminView>(`/admin/quote-requests/${id}/begin-review`),
  updateNotes: (id: string, internalNotes: string | null) =>
    apiPatch<QuoteRequestAdminView>(`/admin/quote-requests/${id}/notes`, { internalNotes }),
  compose: (id: string, body: ComposeQuoteBody) =>
    apiPost<QuoteAdminView>(`/admin/quote-requests/${id}/quotes`, body),
  issue: (id: string, quoteId: string) =>
    apiPost<QuoteRequestAdminView>(`/admin/quote-requests/${id}/quotes/${quoteId}/issue`),
}
