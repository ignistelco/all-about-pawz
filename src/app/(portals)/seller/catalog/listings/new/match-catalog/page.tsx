'use client'

// Match Catalog — search the PLATFORM catalog (every seller's items in
// this tenant, via /api/seller/products?scope=platform&q=) and base a
// new listing on an existing product: the match prefills the standard
// single-listing form, and submission goes through the same review
// queue as any other listing.

import { useEffect, useState } from "react"
import Link from "next/link"
import { ArrowLeft, ScanSearch, Search } from "lucide-react"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"
import { fmtCents } from "@/components/pawz/seller/SellerData"

interface MatchRow {
  id: string
  name: string
  brand?: string | null
  price_cents?: number
  mine?: boolean
}

export default function MatchCatalogPage() {
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<MatchRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (query.trim().length < 2) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setResults(null)
      return
    }
    const t = setTimeout(() => {
      fetch(`/api/seller/products?scope=platform&q=${encodeURIComponent(query.trim())}`, {
        cache: "no-store",
      })
        .then((r) => r.json())
        .then((d) => {
          if (d.error) throw new Error(d.error)
          setResults(Array.isArray(d.products) ? d.products : [])
          setError(null)
        })
        .catch((e) => setError(e instanceof Error ? e.message : "Search failed"))
    }, 300)
    return () => clearTimeout(t)
  }, [query])

  return (
    <div className="mx-auto max-w-2xl">
      <Link
        href="/seller/catalog/listings/new"
        className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back to creation methods
      </Link>
      <div className="mb-6">
        <h2 className="text-lg font-semibold">Add Listing — Match Catalog</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Search the platform catalog and match your product to an existing listing.
        </p>
      </div>

      <div className="relative mb-6">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search products by name…"
          className="w-full rounded-md border bg-card py-2.5 pl-9 pr-3 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
        />
      </div>

      {error && <p className="text-sm text-destructive">Couldn't search the catalog: {error}</p>}

      {results === null ? (
        <SellerLeafEmpty
          icon={ScanSearch}
          title="Search the platform catalog"
          description="Type at least two characters to search products already on the platform. Matching a product prefills the listing form — your listing still goes through review as your own submission."
        />
      ) : results.length === 0 ? (
        <SellerLeafEmpty
          icon={ScanSearch}
          title="No matches"
          description="Nothing in the platform catalog matches that search. Try a different term, or create a new listing with the single or express form."
        />
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {results.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
              <div className="min-w-0">
                <p className="truncate font-medium">{p.name}</p>
                <p className="text-sm text-muted-foreground">
                  {p.brand || "No brand"} · {fmtCents(p.price_cents)}
                  {p.mine ? " · Already your listing" : ""}
                </p>
              </div>
              {!p.mine && (
                <Link
                  href={`/seller/catalog/listings/new/single?name=${encodeURIComponent(p.name)}&brand=${encodeURIComponent(p.brand || "")}`}
                  className="shrink-0 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                >
                  Use this product
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
