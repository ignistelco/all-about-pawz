'use client'

import { Percent } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"

export default function DiscountsPage() {
  return (
    <div className="rounded-xl border bg-card p-6">
      <SellerEmptyState
        icon={Percent}
        title="No discount rules"
        description="Volume discounts, tiered pricing, and other automatic discount rules will be managed here."
      />
    </div>
  )
}
