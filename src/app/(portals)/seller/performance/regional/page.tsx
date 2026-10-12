'use client'

import { MapPin } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"

function StatCard({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-xl border bg-card p-5">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-2 text-3xl font-bold text-muted-foreground">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </div>
  )
}

export default function RegionalPage() {
  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Regional Performance"
        description="How your orders perform by buyer region."
      />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Regions served" value="—" hint="Distinct buyer regions in 30 days" />
        <StatCard label="Top region" value="—" hint="Region with most orders" />
        <StatCard label="Regional return rate" value="—" hint="Highest return rate by region" />
        <StatCard label="Avg. delivery time" value="—" hint="Slowest region, in days" />
      </div>
      <div className="rounded-xl border bg-card p-6">
        <SellerEmptyState
          icon={MapPin}
          title="No regional data yet"
          description="Region-by-region metrics will appear here once order data is flowing into the performance tables."
        />
      </div>
    </div>
  )
}
