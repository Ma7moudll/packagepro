import type { MoneyGroup } from "@/components/admin/money";
import { apiClient, apiDelete, apiGet, apiPatch, apiPost } from './client'
import type {
  VendorCapabilityRow,
  VendorPriceTierRow,
  VendorSupplierView,
} from '../admin/vendor-supplier'

export type { VendorCapabilityRow, VendorPriceTierRow, VendorSupplierView }

/**
 * Platform operations console API (SPEC-029 Phase 4).
 * All routes are ADMIN-gated server-side; a 403 means the session role
 * is wrong, not the UI.
 */

export interface AdminOverview {
  ordersToday: number
  totalOrders: number
  totalRevenue: number
  unclassifiedOrderCount?: number
  unclassifiedTodayOrderCount?: number
  revenueByCurrency?: MoneyGroup[];
  revenueTodayByCurrency?: MoneyGroup[];
  revenueToday: number
  activeVendors: number
  totalCustomers: number
  pendingHandshakes: number
  pendingSettlements: number
  ordersByStatus: { status: string; count: number }[]
}

export interface AdminOrder {
  id: string
  orderNumber: string
  status: string
  subtotal: string | number
  tax: string | number
  shippingCost: string | number
  total: string | number
  currency: string | null;
  createdAt: string
  customer?: {
    user?: { email?: string; firstName?: string | null; lastName?: string | null } | null
  } | null
  items?: { id: string; productType: string; quantity: number; totalPrice: string | number }[]
  payment?: { id: string; status: string; amount: string | number } | null
  purchaseOrder?: { id: string; poNumber: string; status: string } | null
  shipment?: { id: string; status: string; dhlTrackingNumber?: string | null } | null
}

export interface AdminVendor {
  id: string
  companyName: string
  city: string
  country: string
  isActive: boolean
  qualityRating: number
  // Batch T210m (roadmap step 1): the internal supplier profile
  // fields. Admin surface only — no customer-facing module
  // carries them.
  classification?: 'PRIMARY' | 'SECONDARY' | 'SPECIALIZED' | null
  status?: string
  monthlyCapacity?: number | null
  createdAt: string
  user?: { email?: string; firstName?: string | null; lastName?: string | null; lastLoginAt?: string | null } | null
  _count?: { purchaseOrders: number; handshakes: number; productions: number; reviews: number; capabilities?: number; priceTiers?: number }
}

export interface AdminCustomer {
  id: string
  email?: string | null
  firstName?: string | null
  lastName?: string | null
  memberSince?: string | null
  ordersCount: number
  unclassifiedOrderCount?: number
  lifetimeValueByCurrency?: MoneyGroup[];
  lifetimeValue: number
}

export interface Pagination {
  page: number
  limit: number
  total: number
  totalPages: number
}

export const adminApi = {
  getOverview: () => apiGet<AdminOverview>('/admin/overview'),

  getOrders: (params?: { page?: number; limit?: number; status?: string; search?: string }) => {
    const query: Record<string, string> = {}
    if (params?.page) query.page = String(params.page)
    if (params?.limit) query.limit = String(params.limit)
    if (params?.status) query.status = params.status
    if (params?.search) query.search = params.search
    return apiGet<AdminOrder[]>('/admin/orders', query)
  },

  getVendors: (params?: { page?: number; limit?: number; active?: 'true' | 'false' }) => {
    const query: Record<string, string> = {}
    if (params?.page) query.page = String(params.page)
    if (params?.limit) query.limit = String(params.limit)
    if (params?.active) query.active = params.active
    return apiGet<AdminVendor[]>('/admin/vendors', query)
  },

  updateVendor: (id: string, data: { isActive?: boolean; qualityRating?: number }) =>
    apiPatch<AdminVendor>(`/admin/vendors/${id}`, data),

  // Batch T210m (roadmap step 1): supplier-profile maintenance.
  // All ADMIN-gated server-side; the price list is internal and
  // is never exposed outside this admin module.
  getVendorSupplier: (id: string) =>
    apiGet<VendorSupplierView>(`/admin/vendors/${id}/supplier`),

  updateVendorSupplierProfile: (
    id: string,
    data: { classification?: string | null; status?: string; monthlyCapacity?: number | null },
  ) =>
    apiPatch<{ classification: string | null; status: string; monthlyCapacity: number | null }>(
      `/admin/vendors/${id}/supplier-profile`,
      data,
    ),

  replaceVendorCapabilities: (id: string, capabilities: Partial<VendorCapabilityRow>[]) =>
    apiClient<VendorCapabilityRow[]>(`/admin/vendors/${id}/capabilities`, {
      method: 'PUT',
      body: JSON.stringify({ capabilities }),
    }),

  createVendorPriceTier: (id: string, data: Record<string, unknown>) =>
    apiPost<VendorPriceTierRow>(`/admin/vendors/${id}/price-tiers`, data),

  updateVendorPriceTier: (id: string, tierId: string, data: Record<string, unknown>) =>
    apiPatch<VendorPriceTierRow>(`/admin/vendors/${id}/price-tiers/${tierId}`, data),

  deleteVendorPriceTier: (id: string, tierId: string) =>
    apiDelete<{ deleted: boolean; tierId: string }>(`/admin/vendors/${id}/price-tiers/${tierId}`),

  getCustomers: (params?: { page?: number; limit?: number; search?: string }) => {
    const query: Record<string, string> = {}
    if (params?.page) query.page = String(params.page)
    if (params?.limit) query.limit = String(params.limit)
    if (params?.search) query.search = params.search
    return apiGet<AdminCustomer[]>('/admin/customers', query)
  },

  getSamples: (params?: { status?: string; page?: number; limit?: number }) => {
    const query: Record<string, string> = {}
    if (params?.status) query.status = params.status
    if (params?.page) query.page = String(params.page)
    if (params?.limit) query.limit = String(params.limit)
    return apiGet<AdminSample[]>('/admin/samples', query)
  },
}

export interface AdminSample {
  submissionId: string
  id: string
  status: string
  photoUrls: string[]
  notes?: string | null
  revisionNotes?: string | null
  reviewedAt?: string | null
  updatedAt: string
  production: {
    id: string
    status: string
    progressPercent: number
    purchaseOrder?: {
      poNumber: string
      order?: { id: string; orderNumber: string; status: string } | null
    } | null
    vendor?: { id: string; companyName: string } | null
  }
}

// Phase 1 product publishing + Rate Cards, extended by P0 Admin
// Product CRUD. Products are listed/created/edited through the
// ADMIN-gated /admin/products endpoints (drafts and archived rows
// included); the public catalog is only used to offer subcategory
// options for the create/edit form, because there is no admin
// category endpoint. Status is the sole commercial truth,
// catalogPreview is display-only, and isActive is a deprecated
// derived mirror (published || catalogPreview) that the backend
// syncs on every write and rejects as input — never send it.
export type AdminProductStatus =
  | 'draft'
  | 'ready_for_review'
  | 'published'
  | 'archived'
export type AdminProductCustomisation = 'custom' | 'plain' | 'pre_printed'

export interface AdminProductDimensions {
  length: number
  width: number
  height: number
  unit?: string
}

export interface AdminProductCategoryRef {
  id: string
  slug: string
  name: string
}

export interface AdminProductSubcategoryRef extends AdminProductCategoryRef {
  categoryId?: string
  category?: AdminProductCategoryRef | null
}

export interface AdminProduct {
  id: string
  subcategoryId: string
  slug: string
  name: string
  shortDescription?: string | null
  description?: string | null
  customisation: AdminProductCustomisation | string
  productType: string
  boxType?: string | null
  moq: number
  sizeUnit: string
  baseSizes?: unknown
  minDimensions?: AdminProductDimensions | Record<string, unknown> | null
  maxDimensions?: AdminProductDimensions | Record<string, unknown> | null
  /** Catalog anchor only; never edited here and never a substitute
   *  for an approved exact-match Rate Card price. */
  priceFrom?: string | number | null
  thumbnail?: string | null
  gallery?: string[]
  ecoFlags?: Record<string, unknown> | null
  filters?: Record<string, unknown> | null
  editorDefaults?: Record<string, unknown> | null
  /** @deprecated Derived mirror of status/catalogPreview
   *  (published || catalogPreview), recomputed by the backend.
   *  Read-only: rejected as input. Derive availability from
   *  status + catalogPreview instead. */
  isActive?: boolean
  status: AdminProductStatus | string
  catalogPreview: boolean
  /** Backend-derived: not published but catalog-preview visible. */
  previewOnly?: boolean
  isBestseller?: boolean
  isNew?: boolean
  createdAt?: string
  updatedAt?: string
  subcategory?: AdminProductSubcategoryRef | null
  category?: AdminProductCategoryRef | null
}

/** Fields accepted at create (strict schema: unknown fields and
 *  isActive/priceFrom are rejected). Publishing at create or via
 *  PATCH is held to the same validation as the publish endpoint. */
export interface AdminProductCreateInput {
  subcategoryId: string
  slug: string
  name: string
  shortDescription?: string | null
  description?: string | null
  customisation?: AdminProductCustomisation
  productType?: string
  boxType?: string | null
  moq?: number
  sizeUnit?: string
  minDimensions?: AdminProductDimensions | null
  maxDimensions?: AdminProductDimensions | null
  thumbnail?: string | null
  gallery?: string[]
  ecoFlags?: Record<string, unknown> | null
  filters?: Record<string, unknown> | null
  editorDefaults?: Record<string, unknown> | null
  isBestseller?: boolean
  isNew?: boolean
  status?: AdminProductStatus
  catalogPreview?: boolean
}

export type AdminProductUpdateInput = Partial<AdminProductCreateInput>

export interface AdminSubcategoryOption {
  id: string
  slug: string
  name: string
  categoryId?: string
  categoryName?: string
  categorySlug?: string
}

export interface RateCard {
  id: string; productId: string; materialCode: string;
  unitPrice: string | number; currency: string;
  minQuantity: number | null; maxQuantity: number | null;
  variantId: string | null; sizeCode: string | null;
  validFrom: string | null; validUntil: string | null;
  status: string; createdById: string;
  approvedById: string | null; approvedAt: string | null;
  rejectReason: string | null; rejectedById: string | null; rejectedAt: string | null;
  createdAt: string;
}

interface CatalogCategoryNode {
  id: string
  slug: string
  name: string
  subcategories?: { id: string; slug: string; name: string }[]
}

export const adminProductsApi = {
  /** The admin list paginates (default limit 20, max 100); fetch
   *  every page so drafts/archived rows are never silently cut. */
  listProducts: async () => {
    const first = await apiGet<AdminProduct[]>('/admin/products', {
      page: '1',
      limit: '100',
    })
    const totalPages = first.pagination?.totalPages ?? 1
    if (totalPages <= 1) return first
    const rest = await Promise.all(
      Array.from({ length: totalPages - 1 }, (_, i) =>
        apiGet<AdminProduct[]>('/admin/products', {
          page: String(i + 2),
          limit: '100',
        }),
      ),
    )
    return {
      ...first,
      data: [...(first.data ?? []), ...rest.flatMap((r) => r.data ?? [])],
    }
  },
  getProduct: (id: string) =>
    apiGet<AdminProduct>(`/admin/products/${encodeURIComponent(id)}`),
  createProduct: (data: AdminProductCreateInput) =>
    apiPost<AdminProduct>('/admin/products', data),
  updateProduct: (id: string, data: AdminProductUpdateInput) =>
    apiPatch<AdminProduct>(`/admin/products/${encodeURIComponent(id)}`, data),
  /** Subcategory options from the public catalog's nested
   *  categories (no admin category endpoint exists). Callers merge
   *  in subcategories seen on admin products, which may belong to
   *  categories the public catalog does not expose. */
  listSubcategoryOptions: async (): Promise<AdminSubcategoryOption[]> => {
    const res = await apiGet<CatalogCategoryNode[]>('/catalog')
    const out: AdminSubcategoryOption[] = []
    for (const c of res.data ?? []) {
      for (const s of c.subcategories ?? []) {
        out.push({
          id: s.id,
          slug: s.slug,
          name: s.name,
          categoryId: c.id,
          categoryName: c.name,
          categorySlug: c.slug,
        })
      }
    }
    return out
  },
  publish: (id: string) => apiPost<AdminProduct>(`/admin/products/${id}/publish`, {}),
  unpublish: (id: string) => apiPost<AdminProduct>(`/admin/products/${id}/unpublish`, {}),
  listRateCards: (productId?: string) => apiGet<RateCard[]>('/admin/rate-cards', productId ? { productId } : undefined),
  createRateCard: (data: Record<string, unknown>) => apiPost<RateCard>('/admin/rate-cards', data),
  updateRateCard: (id: string, data: Record<string, unknown>) => apiPatch<RateCard>(`/admin/rate-cards/${id}`, data),
  withdrawRateCard: (id: string) => apiPost<RateCard>(`/admin/rate-cards/${id}/withdraw`, {}),
  submitRateCard: (id: string) => apiPost<RateCard>(`/admin/rate-cards/${id}/submit`, {}),
  approveRateCard: (id: string) => apiPost<RateCard>(`/admin/rate-cards/${id}/approve`, {}),
  rejectRateCard: (id: string, reason: string) => apiPost<RateCard>(`/admin/rate-cards/${id}/reject`, { reason }),
  quote: (slug: string, body: Record<string, unknown>) => apiPost<any>(`/catalog/${slug}/quote`, body),
}
