'use client'

import { PackageSearch } from "lucide-react"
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

export default function InrRatePage() {
  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="INR Rate"
        description="Item-not-received claims relative to your shipped orders."
      />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="INR rate (30d)" value="—" hint="INR claims ÷ shipped orders" />
        <StatCard label="Open claims" value="—" hint="Claims awaiting resolution" />
        <StatCard label="Resolved" value="—" hint="Claims resolved in 30 days" />
        <StatCard label="Trend" value="—" hint="Vs. previous 30 days" />
      </div>
      <div className="rounded-xl border bg-card p-6">
        <SellerEmptyState
          icon={PackageSearch}
          title="No INR data yet"
          description="Item-not-received claim metrics will appear here once claims are tracked for your orders."
        />
      </div>
    </div>
  )
}
