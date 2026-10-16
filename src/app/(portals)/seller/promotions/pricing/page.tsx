'use client'

// Promotions — pricing view: the seller's own promotions (created
// here, stamped with their seller id) split from platform campaigns,
// each with codes, values, usage, and windows.

import PromoList from "../_components/PromoList"

export default function PromotionsPricingPage() {
  return (
    <PromoList
      title="Promotions"
      description="Your own promotions and the marketplace's platform campaigns — yours are created here and applied at checkout."
      filter="all"
      emptyTitle="No promotions running"
      emptyDescription="Promotions you create, and platform campaigns, appear here with their code, value, and window."
      sellerCreate
    />
  )
}
