import { SearchResults } from "./search-results"

// ---------------------------------------------------------------------------
// SearchHome — the landing for an address that matches nothing (owner
// doctrine 2026-10-22: "there should not be any 404 pages at all;
// everything should route and have a home; Algolia search is the home
// for unmatched/garbled paths").
//
// A garbled or stale URL is served the shop search experience IN PLACE —
// HTTP 200 at the requested address, no redirect, no error page — with
// the path's own words as the query, rendered by the same SearchResults
// surface /shop?q= uses (the enterprise/Algolia search stack behind
// /api/shop/search). A stale product slug lands on its closest products;
// pure gibberish lands on the search surface's own no-matches state with
// the departments one click away — never a dead end.
// ---------------------------------------------------------------------------

/** Path segments → a human search query: "zilla-durable_dishes.html" →
 * "zilla durable dishes". Extensions and punctuation are noise to the
 * search; the words are the signal. */
export function queryFromSegments(segments: string[]): string {
  const cleaned = segments
    .join(" ")
    .replace(/\.(html?|php|aspx?|jsp)$/i, "")
    .replace(/[-_]+/g, " ")
    .replace(/[^a-zA-Z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120)
  return cleaned || segments.join(" ").trim().slice(0, 120)
}

export function SearchHome({ query }: { query: string }) {
  return <SearchResults searchParams={{ q: query }} />
}
