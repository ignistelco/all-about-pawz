'use client'

import { Truck } from "lucide-react"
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

export default function LateShipmentPage() {
  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Late Shipment"
        description="Orders that shipped after the promised ship date."
      />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Late shipment rate (30d)" value="—" hint="Late shipments ÷ total shipments" />
        <StatCard label="Late shipments" value="—" hint="Orders shipped late in 30 days" />
        <StatCard label="On-time rate" value="—" hint="Orders shipped on time" />
        <StatCard label="Trend" value="—" hint="Vs. previous 30 days" />
      </div>
      <div className="rounded-xl border bg-card p-6">
        <SellerEmptyState
          icon={Truck}
          title="No shipment data yet"
          description="Shipment timeliness metrics will appear here once your orders ship with tracking."
        />
      </div>
    </div>
  )
}
