"use client"

import { useCallback, useEffect, useState } from "react"
import { useParams, useRouter } from "next/navigation"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { useAuth } from "@/providers/auth-provider"
import { adminNotificationsApi } from "@/lib/api/admin-notifications"

/**
 * Phase E-3d1: per-order admin notification recovery.
 * Notification failure is separate from business success: a failed
 * notification never means the order/shipment/delivery failed.
 * Delivered/completed delivery state is not exposed by any read
 * endpoint, so it is shown as not exposed — never guessed.
 */
export default function AdminOrderNotificationsPage() {
  const { user, isLoading: authLoading } = useAuth()
  const router = useRouter()
  const params = useParams()
  const orderId = String(params?.id ?? "")
  const [order, setOrder] = useState<any>(null)
  const [shipment, setShipment] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [lastResult, setLastResult] = useState<string | null>(null)

  useEffect(() => {
    if (!authLoading && (!user || user.role !== "ADMIN")) router.push("/login")
  }, [user, authLoading, router])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setOrder(await adminNotificationsApi.getOrder(orderId))
      try {
        setShipment(await adminNotificationsApi.getShipment(orderId))
      } catch {
        setShipment(null)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load notifications")
    } finally {
      setLoading(false)
    }
  }, [orderId])

  useEffect(() => {
    if (user?.role === "ADMIN") void load()
  }, [user, load])

  const act = async (key: string, fn: () => Promise<any>) => {
    if (busy) return
    setBusy(key)
    setError(null)
    try {
      const res = await fn()
      setLastResult(JSON.stringify(res?.notification ?? res?.statusNotification ?? res?.notifications ?? res))
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Resend failed")
    } finally {
      setBusy(null)
    }
  }

  if (authLoading || loading) return <p>Loading notifications… / جارٍ تحميل الإشعارات…</p>
  if (!order) return <p>{error ?? "Order not found."}</p>

  const pos: any[] = order.purchaseOrders ?? (order.purchaseOrder ? [order.purchaseOrder] : [])

  return (
    <div>
      <h1>
        Notifications / الإشعارات — {order.orderNumber} <Badge>{order.status}</Badge>
      </h1>
      <p>
        A failed notification does not mean the order, shipment, or delivery failed.
        / فشل الإشعار لا يعني فشل الطلب أو الشحن أو التسليم.
      </p>
      {error ? <p role="alert">{error}</p> : null}
      {lastResult ? <p>Last resend result: {lastResult}</p> : null}
      <Card>
        <CardHeader>
          <CardTitle>Order creation / إنشاء الطلب</CardTitle>
        </CardHeader>
        <CardContent>
          <p>
            State: {order.notification?.state ?? "not exposed"}
            {order.notification?.failureCode ? ` (${order.notification.failureCode})` : ""}
          </p>
          <Button disabled={busy !== null} onClick={() => void act("created", () => adminNotificationsApi.resendCreated(orderId))}>
            Resend / إعادة إرسال
          </Button>
        </CardContent>
      </Card>
      {pos.map((po) => (
        <Card key={po.id}>
          <CardHeader>
            <CardTitle>PO {po.poNumber} — supplier notification / إشعار المورد</CardTitle>
          </CardHeader>
          <CardContent>
            <p>
              State: {po.notificationState ?? "not exposed"}
              {po.notificationFailureCode ? ` (${po.notificationFailureCode})` : ""}
              {po.notificationAttempts != null ? ` · attempts ${po.notificationAttempts}` : ""}
            </p>
            <Button disabled={busy !== null} onClick={() => void act(`po-${po.id}`, () => adminNotificationsApi.resendPo(po.id))}>
              Resend / إعادة إرسال
            </Button>
          </CardContent>
        </Card>
      ))}
      <Card>
        <CardHeader>
          <CardTitle>Shipment / الشحنة</CardTitle>
        </CardHeader>
        <CardContent>
          {!shipment ? (
            <p>No shipment yet. / لا شحنة بعد.</p>
          ) : (
            <div>
              <p>
                Supplier: {shipment.vendorNotificationState ?? "not exposed"}
                {shipment.vendorNotificationFailureCode ? ` (${shipment.vendorNotificationFailureCode})` : ""}
              </p>
              <Button disabled={busy !== null} onClick={() => void act("ship-vendor", () => adminNotificationsApi.resendShipment(shipment.id, "vendor"))}>
                Resend supplier / إعادة إرسال للمورد
              </Button>
              <p>
                Customer: {shipment.customerNotificationState ?? "not exposed"}
                {shipment.customerNotificationFailureCode ? ` (${shipment.customerNotificationFailureCode})` : ""}
              </p>
              <Button disabled={busy !== null} onClick={() => void act("ship-customer", () => adminNotificationsApi.resendShipment(shipment.id, "customer"))}>
                Resend customer / إعادة إرسال للعميل
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Delivered / Completed — التسليم / الإكمال</CardTitle>
        </CardHeader>
        <CardContent>
          <p>Delivery state is not exposed by a read endpoint; resend is eligibility-checked by current order status (409 when it does not match).</p>
          <Button disabled={busy !== null} onClick={() => void act("delivered", () => adminNotificationsApi.resendStatus(orderId, "delivered"))}>
            Resend delivered / إعادة إرسال التسليم
          </Button>
          <Button disabled={busy !== null} onClick={() => void act("completed", () => adminNotificationsApi.resendStatus(orderId, "completed"))}>
            Resend completed / إعادة إرسال الإكمال
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
