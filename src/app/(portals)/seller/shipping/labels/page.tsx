'use client'

// Shipping labels — two halves of §7.3: buy a label for an unshipped
// order (the real carrier purchase path behind POST
// /api/seller/orders/bulk-ship — a label exists only when a carrier
// actually issued one, with per-order results that say why when one
// couldn't be bought) and the history of labels already purchased
// (seller_shipping_labels).

import { useEffect, useState } from "react"
import { Loader2, Tag } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { useShippingData, field, formatDate } from "../_components/useShippingData"
import { filterOrders, type OrderRow } from "../../orders/_components/OrdersTable"

type BuyResult =
  | { id: string; ok: true; carrier: string; trackingNumber: string; service: string; rateCents: number; labelUrl: string }
  | { id: string; ok: false; error: string; message: string }

export default function LabelsPage() {
  const { data, loading, error, reload } = useShippingData()
  const [unshipped, setUnshipped] = useState<OrderRow[] | null>(null)
  const [buyingId, setBuyingId] = useState<string | null>(null)
  const [results, setResults] = useState<BuyResult[]>([])
  const [notice, setNotice] = useState<string | null>(null)

  const loadOrders = () => {
    fetch("/api/seller/orders", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d.error) throw new Error(d.error)
        setUnshipped(filterOrders(Array.isArray(d.orders) ? d.orders : [], "unshipped"))
      })
      .catch(() => setUnshipped([]))
  }

  useEffect(loadOrders, [])

  const buyLabel = async (orderId: string) => {
    setBuyingId(orderId)
    setNotice(null)
    try {
      const r = await fetch("/api/seller/orders/bulk-ship", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [orderId] }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "Label purchase failed")
      const batch: BuyResult[] = Array.isArray(d.results) ? d.results : []
      setResults((prev) => [...batch, ...prev.filter((x) => !batch.some((b) => b.id === x.id))])
      const first = batch[0]
      if (first?.ok) {
        setNotice(`Label bought — ${first.carrier} ${first.service}, tracking ${first.trackingNumber}. The order is marked shipped.`)
        loadOrders()
        reload()
      } else if (first) {
        setNotice(first.message)
      }
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Label purchase failed")
    } finally {
      setBuyingId(null)
    }
  }

  return (
    <div>
      <SellerPageHeader
        title="Shipping labels"
        description="Buy carrier labels for orders waiting to ship, and review the labels you've purchased."
      />
      {notice && <p className="mb-4 rounded-md bg-muted px-4 py-2 text-sm">{notice}</p>}

      <div className="mb-8">
        <h2 className="mb-3 text-lg font-semibold">Buy a label</h2>
        {unshipped === null ? (
          <div className="flex min-h-[120px] items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : unshipped.length === 0 ? (
          <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
            No orders are waiting to ship — labels can be bought here as soon as an unshipped order comes in.
            You can also buy labels in bulk from Orders → Unshipped → Bulk ship.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-3 font-medium">Order</th>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 font-medium">Result</th>
                  <th className="px-4 py-3 font-medium">Action</th>
                </tr>
              </thead>
              <tbody>
                {unshipped.map((o) => {
                  const id = String(o.id)
                  const res = results.find((x) => x.id === id)
                  return (
                    <tr key={id} className="border-b last:border-0 hover:bg-muted/30">
                      <td className="px-4 py-3 font-medium">#{id.slice(0, 8)}</td>
                      <td className="px-4 py-3 text-muted-foreground">{o.customer_email || o.email || "—"}</td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {res
                          ? res.ok
                            ? `${res.carrier} ${res.service} · ${res.trackingNumber}`
                            : res.message
                          : "—"}
                      </td>
                      <td className="px-4 py-3">
                        <button
                          onClick={() => buyLabel(id)}
                          disabled={buyingId !== null}
                          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                        >
                          {buyingId === id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          Buy label & ship
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <h2 className="mb-3 text-lg font-semibold">Label history</h2>
      {loading ? (
        <div className="flex min-h-[200px] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : error || !data ? (
        <p className="text-sm text-destructive">Couldn't load labels: {error}</p>
      ) : data.labels.length === 0 ? (
        <SellerEmptyState
          icon={Tag}
          title="No labels yet"
          description="Labels you purchase from the order pages will be listed here with tracking numbers."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-medium">Label</th>
                <th className="px-4 py-3 font-medium">Order</th>
                <th className="px-4 py-3 font-medium">Carrier</th>
                <th className="px-4 py-3 font-medium">Tracking</th>
                <th className="px-4 py-3 font-medium">Date</th>
              </tr>
            </thead>
            <tbody>
              {data.labels.map((l: any, i: number) => (
                <tr key={field(l, "id") + i} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="px-4 py-3 font-medium">
                    <div>#{field(l, "id").slice(0, 8)}</div>
                    {l.label_url ? (
                      <a href={l.label_url} target="_blank" rel="noopener noreferrer" className="text-xs font-normal underline">
                        View / print carrier label
                      </a>
                    ) : (
                      <div className="text-xs font-normal text-muted-foreground">No label file stored</div>
                    )}
                  </td>
                  <td className="px-4 py-3">#{field(l, "order_id", "orderId").slice(0, 8)}</td>
                  <td className="px-4 py-3">{field(l, "carrier", "carrier_name")}</td>
                  <td className="px-4 py-3 font-mono text-xs">{field(l, "tracking_number", "trackingNumber")}</td>
                  <td className="px-4 py-3 text-muted-foreground">{formatDate(l.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
