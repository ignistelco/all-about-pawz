'use client'

// Sales analytics — real totals from the seller's orders
// (/api/seller/dashboard: order count + revenue) plus any measured
// sales facts the platform has recorded for this seller.

import { FactsView } from "../_components/FactsView"
import { fmtCents, useSellerApi } from "@/components/pawz/seller/SellerData"

type DashData = {
  stats: { productCount: number; orderCount: number; revenueCents: number }
}

function SalesTotals() {
  const { data } = useSellerApi<DashData>("/api/seller/dashboard")
  if (!data) return null
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
      {[
        { label: "Revenue (all time)", value: fmtCents(data.stats.revenueCents) },
        { label: "Orders (all time)", value: String(data.stats.orderCount) },
        { label: "Live listings", value: String(data.stats.productCount) },
      ].map((c) => (
        <div key={c.label} className="rounded-xl border bg-card p-5">
          <p className="text-sm text-muted-foreground">{c.label}</p>
          <p className="mt-2 text-3xl font-bold tracking-tight">{c.value}</p>
        </div>
      ))}
    </div>
  )
}

export default function SalesPage() {
  return (
    <FactsView
      title="Sales Analytics"
      description="Track revenue, orders, and units over time."
      needles={["sales", "revenue", "orders", "units_sold", "aov"]}
      emptyTitle="No measured sales facts yet"
      emptyDescription="Your order totals above are live. Period sales measurements (daily revenue, units, average order value) appear here once the platform's measurement jobs have recorded them for your store."
    >
      <SalesTotals />
    </FactsView>
  )
}
