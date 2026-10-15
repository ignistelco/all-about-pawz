'use client'

// Conversion analytics — funnel measurements (views → carts →
// checkouts → orders) recorded for this seller.

import { FactsView } from "../_components/FactsView"

export default function ConversionPage() {
  return (
    <FactsView
      title="Conversion"
      description="How listing views turn into carts, checkouts, and orders."
      needles={["conversion", "funnel", "cart", "checkout"]}
      emptyTitle="No conversion data yet"
      emptyDescription="Conversion is computed from storefront traffic and order events. Once both are flowing for your listings, your view-to-order rates will appear here."
    />
  )
}
