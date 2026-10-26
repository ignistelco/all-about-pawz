'use client'

import { useEffect, useState } from "react"
import Link from "next/link"
import { Loader2, PackageSearch } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import { cn } from "@/lib/utils"

export type OrderRow = {
  id: string
  total_cents?: number | string | null
  total_amount?: number | string | null
  status?: string | null
  payment_status?: string | null
  fulfillment_status?: string | null
  created_at?: string | null
  customer_email?: string | null
  email?: string | null
  /** From seller_orders — the platform's lateness record for this order. */
  is_late?: boolean | null
}

export function orderTotal(row: OrderRow): number {
  // total_cents (the orders LIST API's computed field) is cents; the
  // detail API carries total_amount / subtotal as dollar TEXT ("$34.00")
  // with no total_cents. Dividing a dollar figure by 100 understated the
  // detail header 100× — only the cents field is divided.
  if (row.total_cents !== undefined && row.total_cents !== null && row.total_cents !== "") {
    const n = Number(row.total_cents)
    return isNaN(n) ? 0 : n / 100
  }
  const raw = row.total_amount ?? (row as Record<string, unknown>).subtotal ?? 0
  const m = String(raw ?? "").match(/[0-9]+(?:\.[0-9]+)?/)
  return m ? Number(m[0]) : 0
}

export function orderCustomer(row: OrderRow): string {
  return row.customer_email || row.email || "—"
}

export function orderStatus(row: OrderRow): string {
  return String(row.fulfillment_status || row.status || "pending").replace(/_/g, " ")
}

const STATUS_STYLES: Record<string, string> = {
  shipped: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300",
  delivered: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300",
  acknowledged: "bg-brand-teal/10 text-brand-teal dark:bg-brand-teal/20 dark:text-brand-teal",
  cancelled: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
  refunded: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
  paid: "bg-brand-teal/10 text-brand-teal dark:bg-brand-teal/20 dark:text-brand-teal",
}

export function OrderStatusBadge({ order }: { order: OrderRow }) {
  const label = orderStatus(order)
  const key = label.toLowerCase().split(" ")[0]
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium",
        STATUS_STYLES[key] || "bg-muted text-muted-foreground"
      )}
    >
      {label}
    </span>
  )
}

export function formatOrderDate(iso?: string | null): string {
  if (!iso) return "—"
  const d = new Date(iso)
  return isNaN(d.getTime()) ? "—" : d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
}

export type OrdersFilter = "all" | "unshipped" | "cancelled" | "late"

export function filterOrders(orders: OrderRow[], filter: OrdersFilter): OrderRow[] {
  if (filter === "all") return orders
  if (filter === "late") return orders.filter((o) => o.is_late === true)
  if (filter === "cancelled")
    return orders.filter(
      (o) =>
        String(o.status || "").toLowerCase() === "cancelled" ||
        String(o.fulfillment_status || "").toLowerCase() === "cancelled"
    )
  // unshipped: not shipped/delivered/fulfilled and not cancelled
  const done = new Set(["shipped", "delivered", "fulfilled", "complete", "completed"])
  return orders.filter((o) => {
    const f = String(o.fulfillment_status || "").toLowerCase()
    const s = String(o.status || "").toLowerCase()
    return !done.has(f) && s !== "cancelled" && f !== "cancelled"
  })
}

// Shared orders table used by inbox / unshipped / cancelled.
export function OrdersTable({
  filter,
  emptyTitle,
  emptyDescription,
}: {
  filter: OrdersFilter
  emptyTitle: string
  emptyDescription: string
}) {
  const [orders, setOrders] = useState<OrderRow[] | null>(null)
  const [paused, setPaused] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch("/api/seller/orders", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d.error) throw new Error(d.error)
        setOrders(Array.isArray(d.orders) ? d.orders : [])
        setPaused(d.operations_paused === true)
      })
      .catch((e) => setError(e.message))
  }, [])

  if (error) {
    return (
      <div className="rounded-xl border bg-card p-8 text-center">
        <p className="text-sm font-medium text-destructive">Couldn't load orders</p>
        <p className="mt-1 text-sm text-muted-foreground">{error}</p>
      </div>
    )
  }

  if (orders === null) {
    return (
      <div className="flex min-h-[300px] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  const visible = filterOrders(orders, filter)
  // E.8: the operations pause is honored on every orders surface — the
  // APIs refuse acknowledge/ship/label purchases while paused, and the
  // seller sees why here instead of hitting unexplained refusals.
  const pauseBanner = paused ? (
    <p className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
      Operations are paused — acknowledging, shipping, and label purchases are on hold until you{" "}
      <Link href="/seller/orders/pause-operations" className="font-medium underline">
        resume operations
      </Link>
      . Cancelling an order and updating tracking on shipped orders still work.
    </p>
  ) : null
  if (!visible.length) {
    return (
      <div>
        {pauseBanner}
        <SellerEmptyState icon={PackageSearch} title={emptyTitle} description={emptyDescription} />
      </div>
    )
  }

  return (
    <div>
      {pauseBanner}
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <th className="px-4 py-3 font-medium">Order</th>
            <th className="px-4 py-3 font-medium">Date</th>
            <th className="px-4 py-3 font-medium">Customer</th>
            <th className="px-4 py-3 font-medium text-right">Total</th>
            <th className="px-4 py-3 font-medium">Status</th>
          </tr>
        </thead>
        <tbody>
          {visible.map((o) => (
            <tr key={String(o.id)} className="border-b last:border-0 hover:bg-muted/30">
              <td className="px-4 py-3">
                <Link
                  href={`/seller/orders/${o.id}`}
                  className="font-medium text-primary hover:underline"
                >
                  #{String(o.id).slice(0, 8)}
                </Link>
              </td>
              <td className="px-4 py-3 text-muted-foreground">{formatOrderDate(o.created_at)}</td>
              <td className="px-4 py-3 text-muted-foreground">{orderCustomer(o)}</td>
              <td className="px-4 py-3 text-right font-medium">
                ${orderTotal(o).toFixed(2)}
              </td>
              <td className="px-4 py-3">
                <OrderStatusBadge order={o} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </div>
  )
}
