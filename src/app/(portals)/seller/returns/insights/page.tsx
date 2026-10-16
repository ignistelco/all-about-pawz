'use client'

// Return insights — computed from the seller's real return record:
// requests by reason and by status, refund totals, and dispute counts,
// all aggregated from the same /api/seller/returns payload the other
// returns surfaces read. With no history, the honest empty state shows.

import { Loader2, BarChart3 } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { useReturnsData, field, refundDollars } from "../_components/useReturnsData"

export default function ReturnInsightsPage() {
  const { data, loading, error } = useReturnsData()

  if (loading) {
    return (
      <div className="flex min-h-[300px] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }
  if (error || !data) {
    return <p className="text-sm text-destructive">Couldn't load insights: {error}</p>
  }

  const { requests, refunds, disputes } = data

  if (requests.length === 0 && refunds.length === 0 && disputes.length === 0) {
    return (
      <div>
        <SellerPageHeader
          title="Return insights"
          description="Understand why customers return your products."
        />
        <SellerEmptyState
          icon={BarChart3}
          title="No return analytics yet"
          description="Return-reason analytics need a history of return requests to work from. Once customers start returning items, you'll see breakdowns by reason, product, and trend over time here."
        />
      </div>
    )
  }

  const byReason = new Map<string, number>()
  const byStatus = new Map<string, number>()
  for (const r of requests as Record<string, unknown>[]) {
    const reason = field(r, "reason_category", "reason") || "Unspecified"
    byReason.set(reason, (byReason.get(reason) || 0) + 1)
    const status = field(r, "status") || "unknown"
    byStatus.set(status, (byStatus.get(status) || 0) + 1)
  }
  // Refund amounts are dollar numerics (see refundDollars) — summing
  // them and then rendering as cents understated the total 100×.
  const refundTotal = (refunds as Record<string, unknown>[]).reduce(
    (sum, r) => sum + refundDollars(r),
    0,
  )

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Return insights"
        description="Understand why customers return your products."
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          { label: "Return requests", value: String(requests.length) },
          { label: "Refunds issued", value: String(refunds.length) },
          { label: "Refund total", value: `$${refundTotal.toFixed(2)}` },
          { label: "Open disputes", value: String(disputes.length) },
        ].map((c) => (
          <div key={c.label} className="rounded-xl border bg-card p-5">
            <p className="text-sm text-muted-foreground">{c.label}</p>
            <p className="mt-2 text-3xl font-bold tracking-tight">{c.value}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border bg-card p-5">
          <h3 className="font-semibold">By reason</h3>
          <ul className="mt-3 divide-y">
            {[...byReason.entries()]
              .sort((a, b) => b[1] - a[1])
              .map(([reason, count]) => (
                <li key={reason} className="flex items-center justify-between py-2.5 text-sm">
                  <span className="capitalize">{reason.replace(/_/g, " ")}</span>
                  <span className="font-medium">{count}</span>
                </li>
              ))}
          </ul>
        </div>
        <div className="rounded-xl border bg-card p-5">
          <h3 className="font-semibold">By status</h3>
          <ul className="mt-3 divide-y">
            {[...byStatus.entries()]
              .sort((a, b) => b[1] - a[1])
              .map(([status, count]) => (
                <li key={status} className="flex items-center justify-between py-2.5 text-sm">
                  <span className="capitalize">{status.replace(/_/g, " ")}</span>
                  <span className="font-medium">{count}</span>
                </li>
              ))}
          </ul>
        </div>
      </div>
    </div>
  )
}
