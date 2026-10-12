'use client'

import { Route } from "lucide-react"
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

export default function CarrierPage() {
  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Carrier Performance"
        description="How each carrier performs on your shipments."
      />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Shipments (30d)" value="—" hint="Total shipments with tracking" />
        <StatCard label="On-time delivery" value="—" hint="Delivered by promised date" />
        <StatCard label="Avg. transit days" value="—" hint="Across all carriers" />
        <StatCard label="Carriers used" value="—" hint="Distinct carriers in 30 days" />
      </div>
      <div className="rounded-xl border bg-card p-6">
        <SellerEmptyState
          icon={Route}
          title="No carrier data yet"
          description="Per-carrier delivery metrics will appear here once your shipments carry tracking."
        />
      </div>
    </div>
  )
}
