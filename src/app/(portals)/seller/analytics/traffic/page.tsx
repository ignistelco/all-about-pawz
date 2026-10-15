'use client'

// Traffic analytics — storefront traffic facts for this seller's
// listings. No storefront traffic source is connected for sellers
// yet (the report engine says the same when a traffic report runs),
// so until measurements exist this page is an honest empty state —
// and the moment traffic facts are recorded, they render here.

import { FactsView } from "../_components/FactsView"

export default function TrafficPage() {
  return (
    <FactsView
      title="Traffic"
      description="Visits, sessions, and page views for your listings."
      needles={["traffic", "visit", "session", "pageview", "page_view", "impression"]}
      emptyTitle="No traffic data yet"
      emptyDescription="No storefront traffic data source is connected for sellers yet. When listing page-view and session measurement is connected, your visits, sessions, and impressions will appear here — nothing is estimated or backfilled."
    />
  )
}
