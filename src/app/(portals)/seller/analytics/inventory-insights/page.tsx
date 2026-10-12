'use client'

import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"
import { Boxes } from "lucide-react"

export default function InventoryInsightsPage() {
  return (
    <div>
      <SellerPageHeader
        title="Inventory Insights"
        description="Stock health, sell-through, and restock timing for your catalog."
      />
      <SellerLeafEmpty
        icon={Boxes}
        title="No inventory insights yet"
        description="Stock health signals — weeks of cover, sell-through rate, and restock recommendations — will appear here once inventory and sales data are connected to analytics."
      />
    </div>
  )
}
