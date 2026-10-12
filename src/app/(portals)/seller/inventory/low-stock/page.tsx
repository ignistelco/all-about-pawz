'use client'

import { AlertTriangle } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"

export default function LowStockPage() {
  // Filtered view over the inventory table's low-stock rows when it exists.
  return (
    <div className="rounded-xl border bg-card p-6">
      <SellerEmptyState
        icon={AlertTriangle}
        title="Nothing running low"
        description="SKUs below their reorder point will show up here with one-click reorder options."
      />
    </div>
  )
}
