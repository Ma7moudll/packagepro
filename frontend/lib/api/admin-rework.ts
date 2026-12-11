import { apiGet, apiPost } from './client'

export interface ReworkRecord {
  id: string
  productionId: string
  poId: string
  orderId: string
  status: string
  cycle: number
  reason: string
  assignedVendorId: string | null
  assignmentHistory: unknown
  producedQuantity: number | null
  defectiveQuantity: number | null
  requiredQuantity: number | null
  reworkedQuantity: number | null
  acceptedQuantity: number | null
  rejectedQuantity: number | null
  createdAt: string
}

/** Phase E-3c: admin rework management over existing routes only.
 *  No close action exists here by design — closure is a QA
 *  re-inspection decision (E-3b). */
export const adminReworkApi = {
  listForProduction: (productionId: string) =>
    apiGet<ReworkRecord[]>(`/production/${productionId}/rework`),
  start: (reworkId: string) => apiPost<ReworkRecord>(`/production/rework/${reworkId}/start`, {}),
  complete: (reworkId: string, reworkedQuantity: number) =>
    apiPost<ReworkRecord>(`/production/rework/${reworkId}/complete`, { reworkedQuantity }),
  reassign: (reworkId: string, vendorId: string, reason: string) =>
    apiPost<ReworkRecord>(`/production/rework/${reworkId}/reassign`, { vendorId, reason }),
  metrics: () => apiGet<unknown>(`/admin/production/rework-metrics`),
}
