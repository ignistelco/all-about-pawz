'use client'

import { Loader2, Gauge } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { useShippingData } from "../_components/useShippingData"

export default function ShippingPerformancePage() {
  const { data, loading, error } = useShippingData()

  return (
    <div>
      <SellerPageHeader
        title="Shipping performance"
        description="On-time rate and carrier performance for your shipments."
      />
      {loading ? (
        <div className="flex min-h-[300px] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : error || !data ? (
        <p className="text-sm text-destructive">Couldn't load performance: {error}</p>
      ) : (
        <SellerEmptyState
          icon={Gauge}
          title="No performance data yet"
          description="On-time rates and carrier breakdowns need a history of shipped orders with tracking. Once you ship orders and the shipping_labels table is wired, your performance metrics will appear here."
        />
      )}
    </div>
  )
}
