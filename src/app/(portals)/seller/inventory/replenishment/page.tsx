'use client'

// Replenishment — the platform's reorder recommendations for this
// seller (seller_replenishment_recommendations): recommended quantity,
// the demand forecast behind it, and the recommendation's status.

import { BrainCircuit } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  StatusPill,
  field,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface InventoryData {
  recommendations: Record<string, unknown>[]
}

export default function InventoryReplenishmentPage() {
  const { data, loading, error } = useSellerApi<InventoryData>("/api/seller/inventory")

  if (loading) return <SellerLoading label="Loading recommendations…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  return (
    <SellerTable
      rows={data.recommendations}
      empty={
        <div className="rounded-xl border bg-card p-6">
          <SellerEmptyState
            icon={BrainCircuit}
            title="No replenishment recommendations"
            description="Reorder suggestions based on demand, lead time, and stock coverage will appear here once your inventory is live and selling."
          />
        </div>
      }
      columns={[
        { header: "SKU", cell: (r) => <span className="font-medium">{field(r, "sku")}</span> },
        { header: "Recommended qty", cell: (r) => field(r, "recommended_qty") },
        { header: "Forecast demand", cell: (r) => field(r, "forecast_demand") },
        { header: "Reason", cell: (r) => <span className="text-muted-foreground">{field(r, "reason")}</span> },
        { header: "Status", cell: (r) => <StatusPill value={r.status} /> },
      ]}
    />
  )
}
