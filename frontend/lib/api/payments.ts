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

  // Mission Stage 4 (4A): the manual-collection ledger. Recording
  // a payment here is the admin's attestation that money arrived
  // through a real-world channel — it is not a provider
  // integration, and no provider is called.
  getOrderPaymentSummary: (orderId: string) =>
    apiGet<OrderPaymentSummary>(`/admin/orders/${orderId}/payment-summary`),

  setOrderPaymentTerms: (
    orderId: string,
    data: { depositRequired: string; basis: 'percent_of_total' | 'fixed_amount'; depositPercent?: string },
  ) => apiPost<OrderPaymentFigures>(`/admin/orders/${orderId}/payment-terms`, data),

  recordOrderPayment: (
    orderId: string,
    data: {
      amount: string
      method: string
      reference: string
      providerTransactionId?: string
      proofReference?: string
      note?: string
    },
  ) =>
    apiPost<{ recordId: string; figures: OrderPaymentFigures }>(
      `/admin/orders/${orderId}/payments`,
      data,
    ),

  recordOrderRefund: (
    orderId: string,
    data: { amount: string; method: string; reference: string; providerTransactionId?: string; note?: string },
  ) =>
    apiPost<{ recordId: string; figures: OrderPaymentFigures }>(
      `/admin/orders/${orderId}/payment-refunds`,
      data,
    ),

  reverseOrderPayment: (recordId: string, reason: string) =>
    apiPost<{ recordId: string; figures: OrderPaymentFigures }>(
      `/admin/payment-records/${recordId}/reverse`,
      { reason },
    ),
}

export interface OrderPaymentFigures {
  orderId: string
  currency: string
  total: string
  providerCaptured: string
  ledgerCollected: string
  ledgerReversed: string
  ledgerRefunded: string
  received: string
  remaining: string
  termsSet: boolean
  depositRequired: string | null
  depositBasis: string | null
  depositSatisfied: boolean
  fullyPaid: boolean
  status: string
}

export interface OrderPaymentRecordView {
  id: string
  orderId: string
  kind: 'collection' | 'reversal' | 'refund'
  amount: string
  currency: string
  method: string
  reference: string
  providerTransactionId: string | null
  proofReference: string | null
  note: string | null
  reversesRecordId: string | null
  recordedById: string
  createdAt: string
}

export interface OrderPaymentSummary {
  figures: OrderPaymentFigures
  terms: {
    depositRequired: string
    depositBasis: string
    depositPercent: string | null
    currency: string
    setById: string
    updatedAt: string
  } | null
  records: OrderPaymentRecordView[]
}
