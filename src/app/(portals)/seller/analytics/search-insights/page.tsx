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
      emptyDescription="When shoppers' searches start matching your listings, the top terms, click-through, and missed-query insights will appear here."
    />
  )
}
