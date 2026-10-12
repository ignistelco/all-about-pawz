'use client'

import { Clock } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"

export default function OrdersLatePage() {
  return (
    <div>
      <SellerPageHeader
        title="Late shipments"
        description="Orders that shipped after their delivery promise date."
      />
      <SellerEmptyState
        icon={Clock}
        title="No late shipments"
        description="Delivery-promise tracking isn't wired yet, so lateness can't be determined. Once delivery promises are connected, orders that miss them will appear here."
      />
    </div>
  )
}
