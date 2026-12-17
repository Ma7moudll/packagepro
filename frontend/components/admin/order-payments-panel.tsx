"use client"

// Mission Stage 4 (4A/4B): the admin order-payments panel.
// Shows the order's payment position (deposit terms, received,
// remaining, derived status), records manual collections /
// internal refunds / reversals against the append-only ledger,
// and carries the purchase-order send (deposit-gated) and
// cancel actions. Recording a payment here is the admin's
// attestation that money arrived through a real-world channel;
// no payment provider is called from this surface.

import { useCallback, useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  paymentsApi,
  type OrderPaymentSummary,
} from "@/lib/api/payments"
import { ordersApi } from "@/lib/api/orders"

const METHODS = ["bank_transfer", "fawry", "instapay", "vodafone_cash", "paymob", "stripe"]

interface PanelPO {
  id: string
  poNumber: string
  status: string
  productType?: string | null
  vendorCost?: string | number | null
  currency?: string | null
}

export function OrderPaymentsPanel({
  orderId,
  purchaseOrders,
  onChanged,
}: {
  orderId: string
  purchaseOrders?: PanelPO[]
  onChanged?: () => void
}) {
  const [summary, setSummary] = useState<OrderPaymentSummary | null>(null)
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState(false)

  const [depositAmount, setDepositAmount] = useState("")
  const [depositBasis, setDepositBasis] = useState<"percent_of_total" | "fixed_amount">("fixed_amount")
  const [depositPercent, setDepositPercent] = useState("")

  const [amount, setAmount] = useState("")
  const [method, setMethod] = useState("bank_transfer")
  const [reference, setReference] = useState("")
  const [providerTxn, setProviderTxn] = useState("")
  const [proofReference, setProofReference] = useState("")

  const [refundAmount, setRefundAmount] = useState("")
  const [refundReference, setRefundReference] = useState("")

  const [reverseReason, setReverseReason] = useState<Record<string, string>>({})
  const [cancelReason, setCancelReason] = useState<Record<string, string>>({})

  const load = useCallback(async () => {
    const r = await paymentsApi.getOrderPaymentSummary(orderId)
    if (r.success && r.data) setSummary(r.data)
  }, [orderId])

  useEffect(() => {
    load().catch((e) => setMessage(e instanceof Error ? e.message : "Failed to load payments"))
  }, [load])

  async function act(fn: () => Promise<unknown>, ok: string) {
    setBusy(true)
    setMessage("")
    try {
      await fn()
      setMessage(ok)
      await load()
      onChanged?.()
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Action failed")
    } finally {
      setBusy(false)
    }
  }

  const figures = summary?.figures
  const reversedIds = new Set(
    (summary?.records ?? []).filter((r) => r.kind === "reversal").map((r) => r.reversesRecordId),
  )

  return (
    <div className="space-y-6">
      {message && <p className="text-sm break-words">{message}</p>}

      <Card>
        <CardHeader>
          <CardTitle>Payment position</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1">
          {!figures ? (
            <p>Loading...</p>
          ) : (
            <>
              <p>Status: {figures.status}</p>
              <p>
                Total: {figures.total} {figures.currency} · Received: {figures.received} · Remaining:{" "}
                {figures.remaining}
              </p>
              <p>
                Provider captured: {figures.providerCaptured} · Ledger collected:{" "}
                {figures.ledgerCollected} · Reversed: {figures.ledgerReversed} · Refunded:{" "}
                {figures.ledgerRefunded}
              </p>
              <p>
                Deposit required:{" "}
                {figures.termsSet ? `${figures.depositRequired} (${figures.depositBasis})` : "not set"} ·{" "}
                Deposit satisfied: {figures.depositSatisfied ? "yes" : "no"}
              </p>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Deposit terms (per agreement)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm">
            Terms belong to this order&apos;s agreement and freeze once a payment is recorded against it.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor="dep-amount">Deposit amount</Label>
              <Input
                id="dep-amount"
                value={depositAmount}
                onChange={(e) => setDepositAmount(e.target.value)}
                placeholder="10000.00"
              />
            </div>
            <div>
              <Label htmlFor="dep-basis">Basis</Label>
              <select
                id="dep-basis"
                className="block min-h-11 w-full rounded border p-2"
                value={depositBasis}
                onChange={(e) => setDepositBasis(e.target.value as typeof depositBasis)}
              >
                <option value="fixed_amount">Fixed amount</option>
                <option value="percent_of_total">Percent of total</option>
              </select>
            </div>
            <div>
              <Label htmlFor="dep-percent">Percent (0-1, percent basis)</Label>
              <Input
                id="dep-percent"
                value={depositPercent}
                onChange={(e) => setDepositPercent(e.target.value)}
                placeholder="0.5"
              />
            </div>
          </div>
          <Button
            disabled={busy || !depositAmount}
            onClick={() =>
              act(
                () =>
                  paymentsApi.setOrderPaymentTerms(orderId, {
                    depositRequired: depositAmount,
                    basis: depositBasis,
                    ...(depositBasis === "percent_of_total" ? { depositPercent } : {}),
                  }),
                "Deposit terms saved.",
              )
            }
          >
            Save deposit terms
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Record a collection</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm">
            Records money actually received through a real-world channel. This does not call any
            payment provider.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="pay-amount">Amount</Label>
              <Input id="pay-amount" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="10000.00" />
            </div>
            <div>
              <Label htmlFor="pay-method">Method</Label>
              <select
                id="pay-method"
                className="block min-h-11 w-full rounded border p-2"
                value={method}
                onChange={(e) => setMethod(e.target.value)}
              >
                {METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="pay-reference">Payment reference (unique)</Label>
              <Input id="pay-reference" value={reference} onChange={(e) => setReference(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="pay-txn">Provider transaction id (optional)</Label>
              <Input id="pay-txn" value={providerTxn} onChange={(e) => setProviderTxn(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="pay-proof">Proof reference (optional)</Label>
              <Input
                id="pay-proof"
                value={proofReference}
                onChange={(e) => setProofReference(e.target.value)}
                placeholder="File id or URL of the transfer proof"
              />
            </div>
          </div>
          <Button
            disabled={busy || !amount || !reference.trim()}
            onClick={() =>
              act(
                () =>
                  paymentsApi.recordOrderPayment(orderId, {
                    amount,
                    method,
                    reference: reference.trim(),
                    ...(providerTxn.trim() ? { providerTransactionId: providerTxn.trim() } : {}),
                    ...(proofReference.trim() ? { proofReference: proofReference.trim() } : {}),
                  }),
                "Collection recorded.",
              )
            }
          >
            Record collection
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Ledger</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {(summary?.records ?? []).length === 0 && <p className="text-sm">No records yet.</p>}
          {(summary?.records ?? []).map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-2 border-b pb-2 text-sm">
              <span className="font-medium">{r.kind}</span>
              <span>
                {r.amount} {r.currency} via {r.method}
              </span>
              <span className="text-slate-500">ref {r.reference}</span>
              <span className="text-slate-500">{new Date(r.createdAt).toLocaleString()}</span>
              {r.kind === "collection" && !reversedIds.has(r.id) && (
                <>
                  <Input
                    className="max-w-56"
                    placeholder="Reversal reason"
                    value={reverseReason[r.id] ?? ""}
                    onChange={(e) => setReverseReason((s) => ({ ...s, [r.id]: e.target.value }))}
                  />
                  <Button
                    variant="outline"
                    disabled={busy || !(reverseReason[r.id] ?? "").trim()}
                    onClick={() =>
                      act(
                        () => paymentsApi.reverseOrderPayment(r.id, (reverseReason[r.id] ?? "").trim()),
                        "Collection reversed.",
                      )
                    }
                  >
                    Reverse
                  </Button>
                </>
              )}
            </div>
          ))}
          <div className="grid gap-3 pt-2 sm:grid-cols-3">
            <div>
              <Label htmlFor="refund-amount">Refund amount</Label>
              <Input id="refund-amount" value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="refund-reference">Refund reference (unique)</Label>
              <Input id="refund-reference" value={refundReference} onChange={(e) => setRefundReference(e.target.value)} />
            </div>
            <div className="flex items-end">
              <Button
                variant="outline"
                disabled={busy || !refundAmount || !refundReference.trim()}
                onClick={() =>
                  act(
                    () =>
                      paymentsApi.recordOrderRefund(orderId, {
                        amount: refundAmount,
                        method,
                        reference: refundReference.trim(),
                      }),
                    "Refund recorded (internal record — no provider was called).",
                  )
                }
              >
                Record refund
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {(purchaseOrders ?? []).length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Purchase orders</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {(purchaseOrders ?? []).map((po) => (
              <div key={po.id} className="flex flex-wrap items-center gap-2 border-b pb-2 text-sm">
                <span className="font-medium">{po.poNumber}</span>
                <span>{po.status}</span>
                {po.productType && <span>{po.productType}</span>}
                {po.vendorCost != null && (
                  <span>
                    cost {String(po.vendorCost)} {po.currency ?? ""}
                  </span>
                )}
                {po.status === "draft" && (
                  <Button
                    disabled={busy || !figures?.depositSatisfied}
                    title={figures?.depositSatisfied ? undefined : "The required deposit is not satisfied yet"}
                    onClick={() => act(() => ordersApi.sendPO(po.id), `PO ${po.poNumber} sent to the vendor.`)}
                  >
                    Send to vendor
                  </Button>
                )}
                {["draft", "pending", "confirmed"].includes(po.status) && (
                  <>
                    <Input
                      className="max-w-56"
                      placeholder="Cancellation reason"
                      value={cancelReason[po.id] ?? ""}
                      onChange={(e) => setCancelReason((s) => ({ ...s, [po.id]: e.target.value }))}
                    />
                    <Button
                      variant="outline"
                      disabled={busy || !(cancelReason[po.id] ?? "").trim()}
                      onClick={() =>
                        act(
                          () => ordersApi.cancelPO(po.id, (cancelReason[po.id] ?? "").trim()),
                          `PO ${po.poNumber} cancelled.`,
                        )
                      }
                    >
                      Cancel PO
                    </Button>
                  </>
                )}
              </div>
            ))}
            <p className="text-sm text-slate-500">
              A draft PO is an internal preparation only — it is sent to the vendor, and becomes a
              purchase commitment, only after the required deposit is satisfied.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
