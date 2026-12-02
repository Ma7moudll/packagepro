"use client"

import { useState, useEffect, useMemo } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Package, Eye, Download, Loader2, ChevronLeft, ChevronRight, AlertCircle } from "lucide-react"
import { useLanguage } from "@/providers/language-provider"
import { formatDate } from "@/lib/utils"
import { formatMoney } from "@/lib/money"
import { useAuth } from "@/providers/auth-provider"
import { ordersApi } from "@/lib/api/orders"
import { loadAllPages } from "@/lib/orders/load-all"
import { financeApi } from "@/lib/api/finance"
import { ORDER_CHIP_KEYS, currencyOf, filterChipCount, isPaid, orderChipLabel, orderStatusLabel, orderTotal, ordersForFilter, paymentStatusLabel, trackingNumber } from "@/lib/orders/projections"
import type { Order, OrderStatus } from "@shared/types"

const PAGE_SIZE = 8

// One chip per order status (T104b): the keys and labels come from
// projections.ts, so a chip's label is always its status's badge
// label and no status is left without a chip.
const FILTERS: { key: OrderStatus | "all"; labelEn: string; labelAr: string }[] = ORDER_CHIP_KEYS.map((key) => ({
  key: key as OrderStatus | "all",
  labelEn: orderChipLabel(key, "en"),
  labelAr: orderChipLabel(key, "ar"),
}))

export default function OrdersPage() {
  const { language } = useLanguage()
  const router = useRouter()
  const { user, isLoading: authLoading } = useAuth()
  const [orders, setOrders] = useState<Order[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<OrderStatus | "all">("all")
  const [page, setPage] = useState(1)
  const [downloading, setDownloading] = useState<string | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)

  const t = (en: string, ar: string) => (language === "ar" ? ar : en)

  useEffect(() => {
    if (!authLoading && !user) {
      router.push("/login?redirect=/orders")
      return
    }
    if (user) loadAllOrders()
  }, [user, authLoading, router])

  const loadAllOrders = async () => {
    setLoading(true)
    setLoadFailed(false)
    // The pure loader (lib/orders/load-all.ts) returns an explicit outcome: a failure envelope or a
    // failure on ANY page is "failed" (partial history discarded), never the empty state (T134).
    const outcome = await loadAllPages<Order>((params) => ordersApi.list(params))
    if (outcome.status === "ok") {
      setOrders(outcome.orders)
    } else if (outcome.status === "unauthorized") {
      router.push("/login?redirect=/orders")
    } else {
      if (outcome.error) console.error("Error loading orders:", outcome.error)
      setLoadFailed(true)
    }
    setLoading(false)
  }

  const filtered = useMemo(() => {
    const base = ordersForFilter(orders, filter)
    return [...base].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    )
  }, [orders, filter])

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount)
  const visible = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const getStatusColor = (status: string) => {
    switch (status) {
      case "delivered":
      case "completed":
        return "bg-emerald-500"
      case "shipped":
        return "bg-blue-500"
      case "in_production":
      case "ready_to_ship":
        return "bg-yellow-500"
      case "awaiting_approval":
      case "pending_review":
        return "bg-amber-500"
      case "cancelled":
        return "bg-red-500"
      default:
        return "bg-slate-500"
    }
  }

  const handleInvoice = async (order: Order) => {
    setDownloading(order.id)
    try {
      await financeApi.saveInvoice(order.id, order.orderNumber)
    } catch (error) {
      console.error("Invoice download failed:", error)
    } finally {
      setDownloading(null)
    }
  }

  if (authLoading || loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
      </div>
    )
  }

  if (!user) return null

  return (
    <div className="min-h-screen bg-slate-50 py-8">
      <div className="container mx-auto px-4 max-w-6xl">
        <h1 className="text-3xl font-bold mb-6">{t("My Orders", "طلباتي")}</h1>

        {/* Status filters */}
        <div className="flex flex-wrap gap-2 mb-6">
          {FILTERS.map((f) => {
            const active = filter === f.key
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => {
                  setFilter(f.key)
                  setPage(1)
                }}
                className={
                  active
                    ? "px-3 py-1.5 rounded-full bg-slate-900 text-white text-sm font-medium"
                    : "px-3 py-1.5 rounded-full bg-white border border-slate-200 text-slate-600 text-sm font-medium hover:bg-slate-100"
                }
              >
                {language === "ar" ? f.labelAr : f.labelEn}
                <span className="ml-1.5 text-xs opacity-70">
                  ({filterChipCount(orders, f.key)})
                </span>
              </button>
            )
          })}
        </div>

        {loadFailed ? (
          <div className="text-center py-12">
            <AlertCircle className="h-16 w-16 text-red-300 mx-auto mb-4" />
            <h2 className="text-2xl font-bold mb-2">{t("Failed to load orders. Please try again", "فشل تحميل الطلبات. حاول مرة أخرى")}</h2>
            <p className="text-slate-600 mb-6">{t("Check your connection and try again.", "تحقق من الاتصال وحاول مرة أخرى.")}</p>
            <Button onClick={() => loadAllOrders()}>{t("Try Again", "المحاولة مرة أخرى")}</Button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-12">
            <Package className="h-16 w-16 text-slate-300 mx-auto mb-4" />
            <h2 className="text-2xl font-bold mb-2">{t("No orders yet", "لا توجد طلبات")}</h2>
            <p className="text-slate-600 mb-6">
              {t("Start shopping to add your first orders", "ابدأ التسوق لإضافة طلباتك الأولى")}
            </p>
            <Link href="/">
              <Button>{t("Browse Products", "تصفح المنتجات")}</Button>
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {visible.map((order) => {
              return (
                <Card key={order.id}>
                  <CardContent className="p-6">
                    <div className="flex items-start justify-between gap-4 flex-wrap">
                      <div className="flex-1 min-w-[240px]">
                        <div className="flex items-center gap-4 mb-2 flex-wrap">
                          <h3 className="font-semibold text-lg">
                            {t("Order", "رقم الطلب")}: {order.orderNumber}
                          </h3>
                          <Badge className={getStatusColor(order.status)}>
                            {orderStatusLabel(order.status, language)}
                          </Badge>
                          <Badge variant="outline">{paymentStatusLabel(order, language)}</Badge>
                        </div>
                        <p className="text-sm text-slate-600 mb-2">
                          {formatDate(order.createdAt, language)}
                        </p>
                        <p className="text-sm text-slate-600 mb-2">
                          {order.items?.length || 0} {t("item(s)", "منتج")} • {formatMoney(orderTotal(order), currencyOf(order))}
                        </p>
                        {trackingNumber(order) && (
                          <p className="text-sm text-emerald-600">
                            {t("Tracking", "رقم التتبع")}: {trackingNumber(order)}
                          </p>
                        )}
                      </div>
                      <div className="flex gap-2">
                        <Link href={`/orders/${order.id}`}>
                          <Button variant="outline" size="sm">
                            <Eye className="h-4 w-4 mr-2" />
                            {t("View", "عرض")}
                          </Button>
                        </Link>
                        {isPaid(order) && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleInvoice(order)}
                            disabled={downloading === order.id}
                          >
                            {downloading === order.id ? (
                              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                            ) : (
                              <Download className="h-4 w-4 mr-2" />
                            )}
                            {t("Invoice", "فاتورة")}
                          </Button>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )
            })}

            {/* Pagination */}
            {pageCount > 1 && (
              <div className="flex items-center justify-center gap-4 pt-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-4 w-4 mr-1" />
                  {t("Prev", "سابق")}
                </Button>
                <span className="text-sm text-slate-500">
                  {t("Page", "صفحة")} {safePage} / {pageCount}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={safePage >= pageCount}
                  onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
                >
                  {t("Next", "التالي")}
                  <ChevronRight className="h-4 w-4 ml-1" />
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}