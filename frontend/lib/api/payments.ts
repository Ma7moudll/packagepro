import { apiGet, apiPost } from './client'
import type { PendingTransfer } from '../admin/pending-transfers'

export type { PendingTransfer }
import type { PaymentIntentRequest, PaymentIntentResponse } from '@shared/types'

export const paymentsApi = {
  createIntent: (data: PaymentIntentRequest) =>
    apiPost<PaymentIntentResponse>('/payments/create-intent', data),

  confirm: (paymentIntentId: string) =>
    apiPost<{ message: string }>('/payments/confirm', { paymentIntentId }),

  // Batch T77: the admin pending-transfers queue.
  listPendingTransfers: () => apiGet<PendingTransfer[]>('/admin/payments/pending'),

  confirmTransfer: (orderId: string) =>
    apiPost<{ orderId: string; status: string; capturedAt: string | null }>(
      `/admin/payments/${orderId}/confirm`,
      {},
    ),
}
