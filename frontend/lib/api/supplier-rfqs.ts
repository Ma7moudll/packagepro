import { apiGet, apiPost } from "./client"

/**
 * Mission Stage 3 (roadmap step 3): the supplier RFQ cycle's
 * client. Two audiences, two view families, mirroring
 * lib/api/quotes.ts:
 *  - adminSupplierRfqsApi returns the ADMIN views — the only
 *    surface where vendor responses are compared and decided.
 *    A supplier cost lives here and in the vendor's OWN view of
 *    its OWN response, nowhere else.
 *  - supplierRfqsApi (vendor) returns the caller's own
 *    invitations/responses only; the backend resolves the
 *    vendor from the caller's identity, so no vendor id is ever
 *    sent from here.
 */

export type SupplierRfqStatus = "OPEN" | "APPROVED" | "CLOSED" | "EXPIRED"

export interface SupplierRfqResponseAdminView {
  id: string
  vendorId: string
  companyName: string
  unitCost: number
  currency: string
  leadTimeDays: number | null
  terms: string | null
  validUntil: string
  status: string
  approvedTierId: string | null
  decidedById: string | null
  decidedAt: string | null
  createdAt: string
}

export interface SupplierRfqInvitationAdminView {
  id: string
  vendorId: string
  companyName: string
  status: string
  response: SupplierRfqResponseAdminView | null
}

export interface SupplierRfqAdminView {
  id: string
  quoteRequestId: string | null
  orderId: string | null
  productId: string | null
  productSlug: string | null
  materialCode: string | null
  quantity: number
  configuration: unknown
  currency: string
  status: string
  responseDeadline: string | null
  createdById: string
  createdAt: string
  updatedAt: string
  invitations: SupplierRfqInvitationAdminView[]
}

export interface CreateSupplierRfqBody {
  quoteRequestId?: string | null
  orderId?: string | null
  productId?: string | null
  productSlug?: string | null
  materialCode?: string | null
  quantity: number
  configuration: Record<string, unknown>
  currency?: string
  responseDeadline?: string | null
  vendorIds?: string[] | null
}

export interface SupplierRfqVendorView {
  id: string
  productId: string | null
  productSlug: string | null
  materialCode: string | null
  quantity: number
  configuration: unknown
  currency: string
  status: string
  responseDeadline: string | null
  createdAt: string
  invitation: { id: string; status: string }
  myResponse: {
    id: string
    unitCost: number
    currency: string
    leadTimeDays: number | null
    terms: string | null
    validUntil: string
    status: string
    createdAt: string
  } | null
}

export interface RespondSupplierRfqBody {
  unitCost: number
  currency?: string
  leadTimeDays?: number | null
  terms?: string | null
  validUntil: string
}

export const adminSupplierRfqsApi = {
  list: (params?: { status?: SupplierRfqStatus; page?: number; limit?: number }) =>
    apiGet<SupplierRfqAdminView[]>("/admin/supplier-rfqs", {
      ...(params?.status ? { status: params.status } : {}),
      ...(params?.page ? { page: String(params.page) } : {}),
      ...(params?.limit ? { limit: String(params.limit) } : {}),
    }),
  get: (id: string) => apiGet<SupplierRfqAdminView>(`/admin/supplier-rfqs/${id}`),
  create: (body: CreateSupplierRfqBody) =>
    apiPost<SupplierRfqAdminView>("/admin/supplier-rfqs", body),
  approve: (id: string, responseId: string) =>
    apiPost<SupplierRfqAdminView>(`/admin/supplier-rfqs/${id}/responses/${responseId}/approve`),
  reject: (id: string, responseId: string) =>
    apiPost<SupplierRfqAdminView>(`/admin/supplier-rfqs/${id}/responses/${responseId}/reject`),
  close: (id: string) => apiPost<SupplierRfqAdminView>(`/admin/supplier-rfqs/${id}/close`),
}

export const supplierRfqsApi = {
  listMine: () => apiGet<SupplierRfqVendorView[]>("/vendors/rfqs"),
  getMine: (id: string) => apiGet<SupplierRfqVendorView>(`/vendors/rfqs/${id}`),
  respond: (id: string, body: RespondSupplierRfqBody) =>
    apiPost<SupplierRfqVendorView>(`/vendors/rfqs/${id}/respond`, body),
  decline: (id: string) => apiPost<SupplierRfqVendorView>(`/vendors/rfqs/${id}/decline`),
}
