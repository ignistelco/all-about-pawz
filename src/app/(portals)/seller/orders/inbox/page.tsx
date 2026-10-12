'use client'

import { OrdersTable } from "../_components/OrdersTable"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"

export default function OrdersInboxPage() {
  return (
    <div>
      <SellerPageHeader
        title="Order inbox"
        description="Every order placed with your shop, newest first."
      />
      <OrdersTable
        filter="all"
        emptyTitle="No orders yet"
        emptyDescription="Orders from your shop will appear here as soon as customers check out."
      />
    </div>
  )
}
