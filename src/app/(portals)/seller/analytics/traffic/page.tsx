'use client'

import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"
import { Users } from "lucide-react"

export default function TrafficPage() {
  return (
    <div>
      <SellerPageHeader
        title="Traffic"
        description="Page views, sessions, and visitor sources for your storefront and listings."
      />
      <SellerLeafEmpty
        icon={Users}
        title="No traffic data yet"
        description="Traffic metrics such as page views, unique visitors, and referrers will show up here once the analytics pipeline starts recording visits to your listings."
      />
    </div>
  )
}
