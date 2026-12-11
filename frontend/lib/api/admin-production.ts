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


export interface AdminProductionSample {
  id: string
  submissionId: string
  status: string
  reviewedBy: string | null
  reviewedAt: string | null
  revisionNotes: string | null
  supersededById: string | null
  createdAt: string
}

export interface AdminProductionRun {
  id: string
  status: string
  progressPercent: number
  startedAt: string | null
  completedAt: string | null
  estimatedCompletionDate: string | null
  samples: AdminProductionSample[]
  inspections: Array<{
    id: string
    status: string
    checklistVersion: string
    submittedAt: string | null
    createdAt: string
  }>
  decisions: Array<{
    id: string
    inspectionId: string
    disposition: string
    decidedByRole: string
    createdAt: string
    customerApprovals: Array<{ id: string; channel: string; createdAt: string }>
  }>
  progressHistory: Array<{
    id: string
    recordedAt: string
    fromPercent: number | null
    toPercent: number | null
  }>
  reworkRecords: Array<{
    id: string
    status: string
    reason: string
    requiredQuantity: number | null
    reworkedQuantity: number | null
    acceptedQuantity: number | null
    rejectedQuantity: number | null
    createdAt: string
  }>
}

export interface AdminOrderProduction {
  order: { id: string; orderNumber: string; status: string; shipmentReady: boolean }
  purchaseOrders: Array<{
    id: string
    poNumber: string
    status: string
    productType: string | null
    createdAt: string
    vendor: { id: string; companyName: string }
    production: AdminProductionRun | null
  }>
}

export const adminProductionApi = {
  getOrderProduction: (orderId: string) =>
    apiGet<AdminOrderProduction>(`/admin/orders/${orderId}/production`),
}
