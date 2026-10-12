'use client'

import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"
import { Search } from "lucide-react"

export default function SearchInsightsPage() {
  return (
    <div>
      <SellerPageHeader
        title="Search Insights"
        description="Which search terms lead buyers to your listings, and how often they click."
      />
      <SellerLeafEmpty
        icon={Search}
        title="No search data yet"
        description="Search terms, impressions, and click-through rates for your products will be listed here once search analytics is enabled for your catalog."
      />
    </div>
  )
}
