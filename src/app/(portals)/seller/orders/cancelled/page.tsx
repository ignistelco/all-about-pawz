'use client'

import { OrdersTable } from "../_components/OrdersTable"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"

export default function OrdersCancelledPage() {
  return (
    <div>
      <SellerPageHeader
        title="Cancelled orders"
        description="Orders that were cancelled before fulfillment."
      />
      <OrdersTable
        filter="cancelled"
        emptyTitle="No cancelled orders"
        emptyDescription="Cancelled orders will appear here so you can review what went wrong."
      />
    </div>
  )
}
