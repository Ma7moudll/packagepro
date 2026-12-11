import { apiGet as apiGetEnvelope, apiPost as apiPostEnvelope } from './client'

// Backend replies use a { success, data } envelope and the shared
// helpers return it untouched; unwrap once here so pages receive data.
async function apiGet<T>(path: string): Promise<T> {
  const res = await apiGetEnvelope<T>(path)
  return res.data
}
async function apiPost<T>(path: string, body?: unknown): Promise<T> {
  const res = await apiPostEnvelope<T>(path, body)
  return res.data
}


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
