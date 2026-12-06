"use client"

// Mission Stage 4: the admin order-payments page. Follows the
// sibling [id]/approval page's pattern (admin-gated, order loaded
// through ordersApi) and mounts the OrderPaymentsPanel: payment
// position, deposit terms, the manual-collection ledger, and
// the purchase-order send/cancel actions.

import { useCallback, useEffect, useState } from "react"
import { useParams } from "next/navigation"
import Link from "next/link"
import { useAuth } from "@/providers/auth-provider"
import { ordersApi } from "@/lib/api/orders"
import { OrderPaymentsPanel } from "@/components/admin/order-payments-panel"
import type { Order } from "@shared/types"

export default function AdminOrderPaymentsPage() {
  const { user, isLoading } = useAuth()
  const { id } = useParams()
  const orderId = String(id || "")
  const [order, setOrder] = useState<Order | null>(null)
  const [message, setMessage] = useState("")

  const load = useCallback(async () => {
    const r = await ordersApi.getById(orderId)
    if (r.success) setOrder(r.data)
  }, [orderId])

  useEffect(() => {
    if (user?.role === "ADMIN")
      load().catch((e) => setMessage(e instanceof Error ? e.message : "Failed to load order"))
  }, [user, load])

  if (isLoading) return <p className="p-6">Loading...</p>
  if (user?.role !== "ADMIN") return <p className="p-6">Admin access required.</p>

  const purchaseOrders = ((order as any)?.purchaseOrders ?? []) as Array<{
    id: string
    poNumber: string
    status: string
    productType?: string | null
    vendorCost?: string | number | null
    currency?: string | null
  }>

  return (
    <div dir="ltr" className="mx-auto max-w-3xl space-y-6 p-4 text-left sm:p-8">
      <Link href="/admin/orders" className="underline">
        Back to orders
      </Link>
      <h1 className="text-2xl font-bold">Payments: {order?.orderNumber || orderId}</h1>
      {message && <p className="text-sm">{message}</p>}
      <OrderPaymentsPanel orderId={orderId} purchaseOrders={purchaseOrders} onChanged={load} />
    </div>
  )
}
