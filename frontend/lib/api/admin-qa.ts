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


export type QaDisposition =
  | 'PASSED'
  | 'CONDITIONALLY_ACCEPTED'
  | 'REWORK_REQUIRED'
  | 'REJECTED'

export interface QaInspection {
  id: string
  productionId: string
  poId: string
  orderId: string
  status: string
  checklistVersion: string
  items: unknown
  notes: string | null
  submittedAt: string | null
  createdAt: string
}

export interface QaDecision {
  id: string
  inspectionId: string
  disposition: string
  reason: string | null
  conditions: Array<{ id: string; text: string; affectsDeliveredProduct: boolean }> | null
  createdAt: string
}

export interface QaState {
  inspections: QaInspection[]
  decisions: QaDecision[]
  approvals: Array<{
    id: string
    decisionId: string
    conditionId: string
    channel: string
    evidenceRef: string | null
    recordedById: string
    createdAt: string
  }>
  rework: Array<{ id: string; status: string; reason: string; createdAt: string }>
}

/** Phase E-3b: admin QA workflow over the existing QA routes only. */
export const adminQaApi = {
  getQA: (productionId: string) => apiGet<QaState>(`/production/${productionId}/qa`),
  createInspection: (productionId: string) =>
    apiPost<QaInspection>(`/production/${productionId}/qa/inspections`, {}),
  updateItems: (inspectionId: string, items: unknown) =>
    apiPost<QaInspection>(`/production/qa/inspections/${inspectionId}/items`, { items }),
  submitInspection: (inspectionId: string) =>
    apiPost<QaInspection>(`/production/qa/inspections/${inspectionId}/submit`, {}),
  recordDecision: (
    inspectionId: string,
    body: {
      disposition: QaDisposition
      reason?: string
      conditions?: Array<{ text: string; affectsDeliveredProduct: boolean }>
    },
  ) => apiPost<QaDecision>(`/production/qa/inspections/${inspectionId}/decision`, body),
  recordCustomerApproval: (
    decisionId: string,
    body: { conditionId: string; channel: string; evidenceRef: string },
  ) => apiPost(`/production/qa/decisions/${decisionId}/customer-approval`, body),
  completeQA: (productionId: string) =>
    apiPost(`/production/${productionId}/qa/complete`, {}),
}
