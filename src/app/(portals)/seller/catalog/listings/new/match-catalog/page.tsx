'use client'

// Match Catalog — search the PLATFORM catalog (every seller's items in
// this tenant, via /api/seller/products?scope=platform&q=) and match to
// an existing product. The catalog is canonical: matching ATTACHES the
// seller's offer to that product as a governed listing pending review
// (POST /api/seller/products { match_product_id } — the imports route's
// matched leg), never a competing duplicate. "Create as new instead"
// remains for a genuinely different product: it prefills the standard
// single-listing form.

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
  const [attachingId, setAttachingId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  // Attach my offer to the matched product: the governed listing is
  // created on the EXISTING catalog item at its current price (my
  // price can be edited afterwards in the listing surfaces), pending
  // review — exactly the imports matched leg.
  const attach = async (p: MatchRow) => {
    setAttachingId(p.id)
    setNotice(null)
    try {
      const res = await fetch("/api/seller/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ match_product_id: p.id }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok || d.error) throw new Error(d.error || "Match failed")
      setResults((rs) => (rs ? rs.map((r) => (r.id === p.id ? { ...r, mine: true } : r)) : rs))
      setNotice(
        `Matched “${p.name}” — your offer was attached to the existing product and submitted for review. No duplicate listing was created. Set your stock under Inventory, and your price in the listing editor.`
      )
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Match failed")
    } finally {
      setAttachingId(null)
    }
  }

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

      {notice && <p className="mb-6 rounded-md bg-muted px-4 py-2 text-sm">{notice}</p>}

      {results === null ? (
        <SellerLeafEmpty
          icon={ScanSearch}
          title="Search the platform catalog"
          description="Type at least two characters to search products already on the platform. Matching attaches your offer to the existing product — it still goes through review as your own submission, and no duplicate product is created."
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
                <span className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => attach(p)}
                    disabled={attachingId === p.id}
                    className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                  >
                    {attachingId === p.id ? "Matching…" : "Sell this product"}
                  </button>
                  <Link
                    href={`/seller/catalog/listings/new/single?name=${encodeURIComponent(p.name)}&brand=${encodeURIComponent(p.brand || "")}`}
                    className="rounded-md border px-3 py-1.5 text-sm hover:bg-muted"
                  >
                    Create as new instead
                  </Link>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
