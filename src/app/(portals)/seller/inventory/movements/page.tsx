'use client'

import { ArrowLeftRight } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"

export default function InventoryMovementsPage() {
  // Reads from inventory_movements when that table exists.
  return (
    <div className="rounded-xl border bg-card p-6">
      <SellerEmptyState
        icon={ArrowLeftRight}
        title="No stock movements yet"
        description="Adjustments, sales, returns, and inbound receipts will be recorded on this timeline."
      />
    </div>
  )
}
