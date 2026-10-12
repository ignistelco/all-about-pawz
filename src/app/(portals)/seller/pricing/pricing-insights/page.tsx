'use client'

import { Gauge } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"

export default function PricingInsightsPage() {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border bg-card p-5">
          <p className="text-sm text-muted-foreground">Listings above market</p>
          <p className="mt-2 text-3xl font-bold">0</p>
        </div>
        <div className="rounded-xl border bg-card p-5">
          <p className="text-sm text-muted-foreground">Listings at market</p>
          <p className="mt-2 text-3xl font-bold">0</p>
        </div>
        <div className="rounded-xl border bg-card p-5">
          <p className="text-sm text-muted-foreground">Listings below market</p>
          <p className="mt-2 text-3xl font-bold">0</p>
        </div>
      </div>
      <div className="rounded-xl border bg-card p-6">
        <SellerEmptyState
          icon={Gauge}
          title="No competitiveness data yet"
          description="Price position versus competing offers will be analyzed here once your listings have price history."
        />
      </div>
    </div>
  )
}
