'use client'

import { Download } from "lucide-react"
import { OrdersTable } from "../_components/OrdersTable"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"

export default function OrdersInboxPage() {
  return (
    <div>
      <SellerPageHeader
        title="Order inbox"
        description="Every order placed with your shop, newest first."
      />
      <div className="mb-4">
        {/* E.10 — CSV export of this seller's orders (seller-scoped API). */}
        <a
          href="/api/seller/orders/export"
          className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted"
        >
          <Download className="h-4 w-4" /> Export orders (CSV)
        </a>
      </div>
      <OrdersTable
        filter="all"
        emptyTitle="No orders yet"
        emptyDescription="Orders from your shop will appear here as soon as customers check out."
      />
    </div>
  )
}
