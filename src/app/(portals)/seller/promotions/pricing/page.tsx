'use client'

// Promotions — pricing view: every campaign on the tenant's
// promotions record, with codes, values, usage, and windows.

import PromoList from "../_components/PromoList"

export default function PromotionsPricingPage() {
  return (
    <PromoList
      title="Promotions"
      description="Campaigns running on the marketplace — created in the catalog product workflow and applied at checkout."
      filter="all"
      emptyTitle="No promotions running"
      emptyDescription="When a promotion is created — in the catalog product workflow, or as a platform campaign — it appears here with its code, value, and window."
    />
  )
}
