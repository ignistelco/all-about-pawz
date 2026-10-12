'use client'

import { BrainCircuit } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"

export default function InventoryReplenishmentPage() {
  // Reads from replenishment_recommendations when that table exists.
  return (
    <div className="rounded-xl border bg-card p-6">
      <SellerEmptyState
        icon={BrainCircuit}
        title="No replenishment recommendations"
        description="AI reorder suggestions based on demand, lead time, and stock coverage will appear here once your inventory is live."
      />
    </div>
  )
}
