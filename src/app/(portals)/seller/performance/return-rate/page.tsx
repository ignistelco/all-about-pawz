'use client'

import { PackageX } from "lucide-react"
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

export default function ReturnRatePage() {
  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Return Rate"
        description="How often buyers return your products, and why."
      />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Return rate (30d)" value="—" hint="Returned units ÷ shipped units" />
        <StatCard label="Returns (30d)" value="—" hint="Total return requests" />
        <StatCard label="Top reason" value="—" hint="Most common return reason" />
        <StatCard label="Trend" value="—" hint="Vs. previous 30 days" />
      </div>
      <div className="rounded-xl border bg-card p-6">
        <SellerEmptyState
          icon={PackageX}
          title="No return data yet"
          description="Return metrics will appear here once returns are tracked for your orders."
        />
      </div>
    </div>
  )
}
