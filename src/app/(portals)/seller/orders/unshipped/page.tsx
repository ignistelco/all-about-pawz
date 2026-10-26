'use client'

import Link from "next/link"
import { OrdersTable } from "../_components/OrdersTable"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"

export default function OrdersUnshippedPage() {
  return (
    <div>
      <SellerPageHeader
        title="Unshipped orders"
        description="Orders that still need to be acknowledged or shipped."
      />
      <div className="mb-4 flex gap-2">
        <Link
          href="/seller/orders/bulk-acknowledge"
          className="rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-muted"
        >
          Bulk acknowledge
        </Link>
        <Link
          href="/seller/orders/bulk-ship"
          className="rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-muted"
        >
          Bulk ship
        </Link>
      </div>
      <OrdersTable
        filter="unshipped"
        emptyTitle="Nothing waiting to ship"
        emptyDescription="Every order has been shipped or acknowledged. Nice work."
      />
    </div>
  )
}
