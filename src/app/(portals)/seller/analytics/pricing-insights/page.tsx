'use client'

import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"
import { Tag } from "lucide-react"

export default function PricingInsightsPage() {
  return (
    <div>
      <SellerPageHeader
        title="Pricing Insights"
        description="How your prices compare to competing offers on the same products."
      />
      <SellerLeafEmpty
        icon={Tag}
        title="No pricing data yet"
        description="Price competitiveness — how your offers stack up against the lowest competing price — will show up here once competitive pricing feeds are connected."
      />
    </div>
  )
}
