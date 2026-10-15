'use client'

// Late shipments — orders the platform's fulfillment record flags as
// late (seller_orders.is_late, merged into the orders API). The page
// renders the shared orders table filtered to those orders; lateness
// is the platform's determination against the delivery promise, not a
// guess from dates.

import { OrdersTable } from "../_components/OrdersTable"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"

export default function OrdersLatePage() {
  return (
    <div>
      <SellerPageHeader
        title="Late shipments"
        description="Orders that shipped after their delivery promise date."
      />
      <OrdersTable
        filter="late"
        emptyTitle="No late shipments"
        emptyDescription="No orders on your record are flagged late. Orders that miss their delivery promise will appear here."
      />
    </div>
  )
}
