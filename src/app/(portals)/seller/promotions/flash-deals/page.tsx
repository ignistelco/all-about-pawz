'use client'

// Flash deals — active campaigns ending within seven days: the
// time-boxed deals buyers see featured during promotional events.
// Enrolling a listing in Flash Deals IS creating a promotion with a
// near end date (there is no separate flash-deal store — the flash
// set is derived from the one promotions system), so this surface
// carries the same seller create/edit form as Promotions: create a
// promotion ending within seven days and it is enrolled here for its
// final week.

import PromoList from "../_components/PromoList"

export default function FlashDealsPage() {
  return (
    <PromoList
      title="Flash Deals"
      description="Active promotions ending within the next seven days. Create a promotion with an end date inside the next seven days to enroll it as a flash deal."
      filter="flash"
      emptyTitle="No flash deals right now"
      emptyDescription="Flash deals are promotions with a near end date. Create one with the button above — set its end within seven days and it appears here for its final week."
      sellerCreate
    />
  )
}
