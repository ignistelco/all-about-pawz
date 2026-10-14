'use client'

// Discounts — the discount-type campaigns from the one promotions
// system (commerce_promotions via /api/seller/promotions).
// Promotions are created in the catalog product workflow (the
// platform's one-promotions-system ruling); this is the discount
// view over that same record.

import PromoList from "../../promotions/_components/PromoList"

export default function DiscountsPage() {
  return (
    <PromoList
      title="Discounts"
      description="Discount promotions on the marketplace — percentage and amount-off campaigns."
      filter="discounts"
      emptyTitle="No discounts running"
      emptyDescription="Create a promotion while adding or editing a product in the catalog — it appears here, and in the campaign list, automatically."
    />
  )
}
