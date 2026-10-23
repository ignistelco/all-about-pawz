'use client'

// Traffic analytics (§9.2) — storefront traffic facts for this
// seller's listings, computed by computeSellerMetrics from the
// storefront's analytics_events: product views and the sessions
// behind them, attributed through the events' items
// (item → commerce_catalog_items.metadata.seller_id). Until a
// measurement run records facts for this seller, the page is an
// honest empty state — nothing is estimated or backfilled.

import { FactsView } from "../_components/FactsView"

export default function TrafficPage() {
  return (
    <FactsView
      title="Traffic"
      description="Visits, sessions, and page views for your listings."
      needles={["traffic", "visit", "session", "pageview", "page_view", "impression"]}
      emptyTitle="No traffic data yet"
      emptyDescription="No traffic has been measured for your listings yet. As shoppers view your products on the storefront, the platform records their views and sessions here — nothing is estimated or backfilled."
    />
  )
}
