'use client'

// Search insights — what shoppers searched for, from the shop's own
// recorded search events (public.search_events, beaconed by the header
// search to /api/shop/search/events and served here via
// /api/seller/analytics). Those events carry NO seller attribution —
// a query, the result count shown, and the clicked result's href —
// so the figures below are the STORE-WIDE search record for the last
// 30 days, labeled as such: they show the demand sellers compete for,
// and no per-seller search breakdown is claimed, because the recorded
// events cannot support one. (The previous version of this page said
// search runs on Algolia and nothing is recorded — stale: the
// platform records its own search events now.) Seller-specific
// measured facts, when the measurement engine records any, render
// through FactsView below.

import { FactsView } from "../_components/FactsView"
import { useSellerApi } from "@/components/pawz/seller/SellerData"

type SearchStats = {
  recorded: true
  windowDays: number
  totalSearches: number
  searchesWithResults: number
  zeroResultSearches: number
  clicks: number
  clickThroughPct: number | null
  topQueries: { query: string; searches: number }[]
  zeroResultQueries: { query: string; searches: number }[]
  derivation: string
}

type AnalyticsSearchData = { search: SearchStats | null }

function StoreSearchRecord() {
  const { data } = useSellerApi<AnalyticsSearchData>("/api/seller/analytics")
  if (!data) return null
  const s = data.search
  if (!s) {
    return (
      <div className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
        The search-event store isn&apos;t reachable right now, so no search figures are shown —
        nothing is estimated in its place.
      </div>
    )
  }
  if (s.totalSearches === 0) {
    return (
      <div className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
        Store-wide search record (last {s.windowDays} days): no searches have been recorded yet.
        The shop header search records every submitted search and result click — once shoppers
        search, the top terms and zero-result terms will appear here.
      </div>
    )
  }
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          { label: `Searches, store-wide (${s.windowDays}d)`, value: s.totalSearches.toLocaleString() },
          { label: "With results", value: s.searchesWithResults.toLocaleString() },
          { label: "Zero-result searches", value: s.zeroResultSearches.toLocaleString() },
          {
            label: "Result clicks",
            value: `${s.clicks.toLocaleString()}${s.clickThroughPct !== null ? ` (${s.clickThroughPct}%)` : ""}`,
          },
        ].map((c) => (
          <div key={c.label} className="rounded-xl border bg-card p-5">
            <p className="text-sm text-muted-foreground">{c.label}</p>
            <p className="mt-2 text-3xl font-bold tracking-tight">{c.value}</p>
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border bg-card p-5">
          <h3 className="font-semibold">Top search terms (store-wide)</h3>
          {s.topQueries.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">No searches recorded in range.</p>
          ) : (
            <ul className="mt-3 divide-y">
              {s.topQueries.map((q) => (
                <li key={q.query} className="flex items-center justify-between py-2 text-sm">
                  <span className="font-medium">{q.query}</span>
                  <span className="text-muted-foreground">{q.searches.toLocaleString()} searches</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="rounded-xl border bg-card p-5">
          <h3 className="font-semibold">Zero-result terms (store-wide)</h3>
          {s.zeroResultQueries.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">Every recorded search found results.</p>
          ) : (
            <ul className="mt-3 divide-y">
              {s.zeroResultQueries.map((q) => (
                <li key={q.query} className="flex items-center justify-between py-2 text-sm">
                  <span className="font-medium">{q.query}</span>
                  <span className="text-muted-foreground">{q.searches.toLocaleString()} searches</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Search events record the query, the result count, and the clicked result&apos;s link — they
        carry no seller attribution, so these are marketplace-wide figures, not your listings&apos;
        own search performance. A per-seller breakdown would need the events to record which
        seller&apos;s listing was shown or clicked; until they do, none is shown.
      </p>
    </div>
  )
}

export default function SearchInsightsPage() {
  return (
    <FactsView
      title="Search Insights"
      description="The searches that find products on this marketplace — and the ones that should."
      needles={["search", "query", "term", "keyword"]}
      emptyTitle="No seller search measurements yet"
      emptyDescription="The store-wide search record above is live from the shop's recorded search events. Seller-specific search measurements (your listings' impressions and clicks per term) are not recorded yet — the events carry no seller attribution — so none are shown rather than estimated."
    >
      <StoreSearchRecord />
    </FactsView>
  )
}
