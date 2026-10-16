'use client'

// Shipping performance — computed from the seller's real shipping
// record: labels purchased by carrier and total label spend, plus
// open exceptions, from the same /api/seller/shipping payload the
// other shipping surfaces read. On-time rates need delivered-tracking
// history the label record doesn't carry, so the page reports what
// the record supports — counts and spend — and says so.

import { Loader2, Gauge } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { useShippingData, field } from "../_components/useShippingData"
import { fmtCents } from "@/components/pawz/seller/SellerData"

const centsToDollars = (cents: number) => fmtCents(cents)

export default function ShippingPerformancePage() {
  const { data, loading, error } = useShippingData()

  if (loading) {
    return (
      <div className="flex min-h-[300px] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }
  if (error || !data) {
    return <p className="text-sm text-destructive">Couldn't load performance: {error}</p>
  }

  const labels = data.labels as Record<string, unknown>[]
  const exceptions = data.exceptions as Record<string, unknown>[]

  if (labels.length === 0 && exceptions.length === 0) {
    return (
      <div>
        <SellerPageHeader
          title="Shipping performance"
          description="On-time rate and carrier performance for your shipments."
        />
        <SellerEmptyState
          icon={Gauge}
          title="No performance data yet"
          description="Carrier breakdowns and label spend need a history of shipped orders with tracking. Once you buy labels and ship orders, your numbers will appear here."
        />
      </div>
    )
  }

  const byCarrier = new Map<string, { count: number; spend: number }>()
  let totalSpend = 0
  for (const l of labels) {
    const carrier = field(l, "carrier", "provider") || "Unspecified"
    const cost = Number(l.cost) || 0
    const entry = byCarrier.get(carrier) || { count: 0, spend: 0 }
    entry.count += 1
    entry.spend += cost
    totalSpend += cost
    byCarrier.set(carrier, entry)
  }

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Shipping performance"
        description="Carrier performance for your shipments, from your label record."
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        {[
          { label: "Labels purchased", value: String(labels.length) },
          { label: "Label spend", value: centsToDollars(totalSpend) },
          { label: "Open exceptions", value: String(exceptions.filter((e) => !["resolved", "closed"].includes(String(e.status || "open").toLowerCase())).length) },
        ].map((c) => (
          <div key={c.label} className="rounded-xl border bg-card p-5">
            <p className="text-sm text-muted-foreground">{c.label}</p>
            <p className="mt-2 text-3xl font-bold tracking-tight">{c.value}</p>
          </div>
        ))}
      </div>

      <div className="rounded-xl border bg-card p-5">
        <h3 className="font-semibold">By carrier</h3>
        <ul className="mt-3 divide-y">
          {[...byCarrier.entries()]
            .sort((a, b) => b[1].count - a[1].count)
            .map(([carrier, v]) => (
              <li key={carrier} className="flex items-center justify-between py-2.5 text-sm">
                <span className="capitalize">{carrier.replace(/_/g, " ")}</span>
                <span className="text-muted-foreground">
                  {v.count} label{v.count === 1 ? "" : "s"} · {centsToDollars(v.spend)}
                </span>
              </li>
            ))}
        </ul>
        <p className="mt-4 text-xs text-muted-foreground">
          On-time delivery rates are tracked on the Performance pages from your KPI snapshots.
        </p>
      </div>
    </div>
  )
}
