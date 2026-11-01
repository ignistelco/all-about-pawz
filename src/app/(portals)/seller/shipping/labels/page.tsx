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

// The track leg: a purchased label's public tracking page at its
// carrier, built from the carrier + tracking number on the record
// (seller_shipping_labels carries no tracking_url column). Carriers
// the platform doesn't know render the number plainly rather than
// guessing a destination.
function carrierTrackingUrl(carrier: string, tracking: string): string | null {
  const n = encodeURIComponent(String(tracking || "").trim())
  if (!n) return null
  const c = String(carrier || "").toLowerCase()
  if (c.includes("ups")) return `https://www.ups.com/track?tracknum=${n}`
  if (c.includes("fedex") || c.includes("fed ex")) return `https://www.fedex.com/fedextrack/?trknbr=${n}`
  if (c.includes("usps") || c.includes("postal")) return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${n}`
  if (c.includes("dhl")) return `https://www.dhl.com/us-en/home/tracking.html?tracking-id=${n}`
  return null
}

export default function LabelsPage() {
  const { data, loading, error, reload } = useShippingData()
  const [unshipped, setUnshipped] = useState<OrderRow[] | null>(null)
  const [buyingId, setBuyingId] = useState<string | null>(null)
  const [voidingId, setVoidingId] = useState<string | null>(null)
  const [confirmVoidId, setConfirmVoidId] = useState<string | null>(null)
  const [results, setResults] = useState<BuyResult[]>([])
  const [notice, setNotice] = useState<string | null>(null)

  // G.4 — void a purchased label: the label is marked voided and, when
  // it is still the order's live label, the order goes back to
  // unshipped so a replacement can be bought.
  const voidLabel = async (labelId: string) => {
    setVoidingId(labelId)
    setNotice(null)
    try {
      const r = await fetch("/api/seller/shipping", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "label", id: labelId, action: "void" }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "The void didn't go through — please try again.")
      setNotice(
        d.order_released
          ? "Label voided — its order is back to unshipped and can be labeled again."
          : "Label voided.",
      )
      setConfirmVoidId(null)
      loadOrders()
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "The void didn't go through — please try again.")
    } finally {
      setVoidingId(null)
    }
  }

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
      {notice && <p className="mb-4 rounded-lg bg-muted px-4 py-2 text-sm">{notice}</p>}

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
                          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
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
      <p className="mb-3 max-w-2xl text-sm text-muted-foreground">
        Void a label you bought by mistake or no longer need: it's marked voided, and if it's still
        its order's live label the order returns to unshipped so you can buy a replacement. Destroy a
        voided label instead of using it — a parcel already handed to the carrier can't be un-tendered
        here, and postage recovery for it is a claim with the carrier.
      </p>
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
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.labels.map((l: any, i: number) => {
                const lid = field(l, "id")
                const voided = String(l.status || "active").toLowerCase() === "voided"
                return (
                <tr key={lid + i} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="px-4 py-3 font-medium">
                    <div>#{lid.slice(0, 8)}</div>
                    {l.label_url && !voided ? (
                      <a href={l.label_url} target="_blank" rel="noopener noreferrer" className="text-xs font-normal underline">
                        View / print carrier label
                      </a>
                    ) : (
                      <div className="text-xs font-normal text-muted-foreground">{voided ? "Voided — do not use" : "No label file stored"}</div>
                    )}
                  </td>
                  <td className="px-4 py-3">#{field(l, "order_id", "orderId").slice(0, 8)}</td>
                  <td className="px-4 py-3">{field(l, "carrier", "carrier_name")}</td>
                  <td className="px-4 py-3 font-mono text-xs">
                    {(() => {
                      const tn = field(l, "tracking_number", "trackingNumber")
                      const url = voided ? null : carrierTrackingUrl(field(l, "carrier", "carrier_name"), tn)
                      return url ? (
                        <a href={url} target="_blank" rel="noopener noreferrer" className="underline" title="Track at the carrier">
                          {tn}
                        </a>
                      ) : (
                        tn
                      )
                    })()}
                  </td>
                  <td className="px-4 py-3 capitalize">{voided ? "Voided" : "Active"}</td>
                  <td className="px-4 py-3 text-muted-foreground">{formatDate(l.created_at)}</td>
                  <td className="px-4 py-3">
                    {voided ? (
                      <span className="text-xs text-muted-foreground">—</span>
                    ) : confirmVoidId === lid ? (
                      <span className="inline-flex gap-1.5">
                        <button
                          onClick={() => voidLabel(lid)}
                          disabled={voidingId !== null}
                          className="rounded-lg border border-destructive/40 px-2.5 py-1 text-xs font-medium text-destructive hover:bg-muted disabled:opacity-50"
                        >
                          {voidingId === lid ? "Voiding…" : "Confirm void"}
                        </button>
                        <button
                          onClick={() => setConfirmVoidId(null)}
                          disabled={voidingId !== null}
                          className="rounded-lg border px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50"
                        >
                          Keep label
                        </button>
                      </span>
                    ) : (
                      <button
                        onClick={() => setConfirmVoidId(lid)}
                        className="rounded-lg border px-2.5 py-1 text-xs font-medium hover:bg-muted"
                      >
                        Void label
                      </button>
                    )}
                  </td>
                </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
