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


export interface NotificationStatus {
  state: string
  failureCode?: string
}

/** Phase E-3d1: per-order admin notification recovery over the
 *  existing resend endpoints only. Read sources: order detail
 *  (created-notification typed status + PO rows), shipment by
 *  order (raw delivery columns for admin). Delivered/completed
 *  state is not exposed by any read endpoint; the page says so
 *  instead of guessing. */
export const adminNotificationsApi = {
  getOrder: (orderId: string) => apiGet<any>(`/orders/${orderId}`),
  getShipment: (orderId: string) => apiGet<any>(`/orders/${orderId}/shipment`),
  resendCreated: (orderId: string) =>
    apiPost<any>(`/orders/${orderId}/resend-created-notification`, {}),
  resendStatus: (orderId: string, which: 'delivered' | 'completed') =>
    apiPost<any>(`/orders/${orderId}/resend-status-notification`, { which }),
  resendPo: (poId: string) => apiPost<any>(`/purchase-orders/${poId}/resend-notification`, {}),
  resendShipment: (shipmentId: string, which: 'vendor' | 'customer') =>
    apiPost<any>(`/shipments/${shipmentId}/resend-notification`, { which }),
}
