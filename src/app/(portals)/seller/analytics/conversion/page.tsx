'use client'

import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"
import { Repeat2 } from "lucide-react"

export default function ConversionPage() {
  return (
    <div>
      <SellerPageHeader
        title="Conversion"
        description="How visitors move from view to cart to purchase."
      />
      <SellerLeafEmpty
        icon={Repeat2}
        title="No conversion data yet"
        description="The conversion funnel — listing views, add-to-carts, and completed checkouts — will appear here once traffic and order events are connected to analytics."
      />
    </div>
  )
}
