import { apiGet, apiPost } from './client'

/** Phase E-3e: vendor production portal over existing routes only.
 *  QA is read-only for vendors; customer approvals arrive as an
 *  approved flag only (no channel/evidence). No reassign, no QA
 *  decision, no shipment creation. */
export const vendorProductionApi = {
  myOrders: () => apiGet<any>('/vendors/orders'),
  poDetail: (poId: string) => apiGet<any>(`/purchase-orders/${poId}`),
  startProduction: (poId: string) => apiPost<any>(`/production/start/${poId}`, {}),
  updateProgress: (productionId: string, progressPercent: number) =>
    apiPost<any>(`/production/${productionId}/progress`, { progressPercent }),
  getQA: (productionId: string) => apiGet<any>(`/production/${productionId}/qa`),
  listRework: (productionId: string) => apiGet<any[]>(`/production/${productionId}/rework`),
  startRework: (reworkId: string) => apiPost<any>(`/production/rework/${reworkId}/start`, {}),
  uploadSamples: (
    productionId: string,
    photos: Array<{ fileName: string; mimeType: string; dataBase64: string }>,
  ) => apiPost<any>(`/production/${productionId}/samples`, { photos }),
  completeRework: (reworkId: string, reworkedQuantity: number) =>
    apiPost<any>(`/production/rework/${reworkId}/complete`, { reworkedQuantity }),
}
