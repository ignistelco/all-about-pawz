'use client'

// Search insights — the search terms that surface this seller's
// listings, from recorded search measurements and insights.

import { FactsView } from "../_components/FactsView"

export default function SearchInsightsPage() {
  return (
    <FactsView
      title="Search Insights"
      description="The searches that find your products — and the ones that should."
      needles={["search", "query", "term", "keyword"]}
      emptyTitle="No search data yet"
      emptyDescription="Shop search runs on Algolia (external) — its query analytics are not recorded in this platform's database, so no search measurements exist to show. Nothing is estimated or backfilled; if search measurement is connected, top terms and click-through will appear here."
    />
  )
}
