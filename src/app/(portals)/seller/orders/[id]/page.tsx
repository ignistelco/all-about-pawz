'use client'

import { useEffect, useState } from "react"
import { useParams } from "next/navigation"
import Link from "next/link"
import { ArrowLeft, Loader2, User, MapPin, Truck, FileText, History } from "lucide-react"
import {
  OrderRow,
  OrderStatusBadge,
  orderTotal,
  orderCustomer,
  formatOrderDate,
} from "../_components/OrdersTable"

type OrderItem = {
  id: string
  product_id?: string | null
  name?: string | null
  quantity?: number | null
  unit_price?: number | string | null
}

type TimelineEvent = { at: string; title: string; detail?: string }

type Detail = { order: OrderRow & Record<string, any>; items: OrderItem[]; timeline: TimelineEvent[] }

function Card({ title, icon: Icon, children }: { title: string; icon: any; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border bg-card p-5">
      <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        <Icon className="h-4 w-4" /> {title}
      </h2>
      {children}
    </div>
  )
}

export default function OrderDetailPage() {
  const params = useParams()
  const id = typeof params?.id === "string" ? params.id : ""
  const [detail, setDetail] = useState<Detail | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!id) return
    fetch(`/api/seller/orders/${encodeURIComponent(id)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d.error) throw new Error(d.error)
        setDetail(d)
      })
      .catch((e) => setError(e.message))
  }, [id])

  if (error) {
    return (
      <div>
        <Link href="/seller/orders/inbox" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to orders
        </Link>
        <div className="rounded-xl border bg-card p-8 text-center">
          <p className="text-sm font-medium text-destructive">Couldn't load this order</p>
          <p className="mt-1 text-sm text-muted-foreground">{error}</p>
        </div>
      </div>
    )
  }

  if (!detail) {
    return (
      <div className="flex min-h-[300px] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  const { order, items, timeline } = detail
  const address = order.shipping_address
    ? typeof order.shipping_address === "string"
      ? order.shipping_address
      : JSON.stringify(order.shipping_address, null, 2)
    : null

  return (
    <div>
      <Link href="/seller/orders/inbox" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Back to orders
      </Link>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Order #{String(order.id).slice(0, 8)}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Placed {formatOrderDate(order.created_at)} · {items.length} item{items.length === 1 ? "" : "s"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <OrderStatusBadge order={order} />
          <span className="text-lg font-bold">${orderTotal(order).toFixed(2)}</span>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Line items" icon={FileText}>
          {items.length === 0 ? (
            <p className="text-sm text-muted-foreground">No line items recorded for this order.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="py-2 font-medium">Item</th>
                  <th className="py-2 font-medium text-right">Qty</th>
                  <th className="py-2 font-medium text-right">Price</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={String(it.id)} className="border-b last:border-0">
                    <td className="py-2">{it.name || "Unnamed item"}</td>
                    <td className="py-2 text-right">{it.quantity ?? "—"}</td>
                    <td className="py-2 text-right">
                      {it.unit_price != null ? `$${(Number(it.unit_price) / 100).toFixed(2)}` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <div className="grid gap-4">
          <Card title="Customer" icon={User}>
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between"><dt className="text-muted-foreground">Email</dt><dd>{orderCustomer(order)}</dd></div>
              {order.customer_id && (
                <div className="flex justify-between"><dt className="text-muted-foreground">Customer ID</dt><dd className="font-mono text-xs">{String(order.customer_id).slice(0, 12)}</dd></div>
              )}
              <div className="flex justify-between"><dt className="text-muted-foreground">Payment</dt><dd className="capitalize">{String(order.payment_status || "—").replace(/_/g, " ")}</dd></div>
            </dl>
          </Card>

          <Card title="Shipping" icon={Truck}>
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between"><dt className="text-muted-foreground">Method</dt><dd className="capitalize">{String(order.fulfillment_method || "—").replace(/_/g, " ")}</dd></div>
              {order.carrier && <div className="flex justify-between"><dt className="text-muted-foreground">Carrier</dt><dd>{order.carrier}</dd></div>}
              {order.tracking_number && <div className="flex justify-between"><dt className="text-muted-foreground">Tracking</dt><dd className="font-mono text-xs">{order.tracking_number}</dd></div>}
              {order.tracking_status && <div className="flex justify-between"><dt className="text-muted-foreground">Tracking status</dt><dd className="capitalize">{String(order.tracking_status).replace(/_/g, " ")}</dd></div>}
            </dl>
            {address && (
              <div className="mt-3 border-t pt-3">
                <p className="mb-1 flex items-center gap-1 text-xs font-medium uppercase tracking-wide text-muted-foreground"><MapPin className="h-3 w-3" /> Ship to</p>
                <p className="whitespace-pre-wrap text-sm">{address}</p>
              </div>
            )}
            {order.notes && (
              <p className="mt-3 border-t pt-3 text-sm text-muted-foreground"><span className="font-medium text-foreground">Note: </span>{order.notes}</p>
            )}
          </Card>
        </div>
      </div>

      <div className="mt-4">
        <Card title="Timeline" icon={History}>
          {timeline.length === 0 ? (
            <p className="text-sm text-muted-foreground">No order events recorded.</p>
          ) : (
            <ol className="relative space-y-4 border-l pl-5">
              {timeline.map((ev, i) => (
                <li key={i} className="relative">
                  <span className="absolute -left-[26px] top-1 h-2.5 w-2.5 rounded-full bg-primary" />
                  <p className="text-sm font-medium">{ev.title}</p>
                  {ev.detail && <p className="text-sm text-muted-foreground">{ev.detail}</p>}
                  <p className="text-xs text-muted-foreground">{formatOrderDate(ev.at)}</p>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </div>
  )
}
