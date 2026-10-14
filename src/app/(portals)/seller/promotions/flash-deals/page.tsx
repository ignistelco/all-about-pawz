'use client'

// Flash deals — active campaigns ending within seven days: the
// time-boxed deals buyers see featured during promotional events.

import PromoList from "../_components/PromoList"

export default function FlashDealsPage() {
  return (
    <PromoList
      title="Flash Deals"
      description="Active promotions ending within the next seven days."
      filter="flash"
      emptyTitle="No flash deals right now"
      emptyDescription="Flash deals are promotions with a near end date. When a campaign is set to end within seven days, it appears here for its final week."
    />
  )
}
