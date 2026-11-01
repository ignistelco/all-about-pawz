'use client'

// Buy Box — there is no separate buy-box table: the box is won on
// the storefront from the offer itself. This surface shows the
// seller's own offers as the box sees them — listing, price, review
// state — plus the offer's real standing for its SKU: how many
// offers in the tenant carry the same SKU (the platform's canonical
// match key) and the lowest live price among them, both computed
// server-side by /api/seller/products from the live catalog record.
// "Winning" here means exactly: your price is the lowest (or tied
// lowest) among priced offers for the SKU — nothing is estimated.
// A seller who is behind can act here: "Match lowest price" writes
// that lowest live price as their own through PATCH
// /api/seller/products/[id] (the listing editor's own price write —
// a new commerce_prices row plus the governed listing price). The
// match target is the marketplace's own lowest live offer for the
// SKU; the platform records no off-site/external competitor prices,
// so there is no external price feed to match against — the
// standing and the match both come from the live catalog record.

import { useState } from "react"
import { Trophy } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, SellerTable, StatusPill, field, fmtCents, useSellerApi,
} from "@/components/pawz/seller/SellerData"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"

type ProductsData = { products: Record<string, unknown>[] }

function standing(r: Record<string, unknown>): string {
  const offers = Number(r.offers_count ?? 0)
  const mine = Number(r.price_cents ?? 0)
  const lowest = r.lowest_price_cents != null ? Number(r.lowest_price_cents) : null
  if (!field(r, "sku") || field(r, "sku") === "—") return "Only offer (no SKU to match)"
  if (offers <= 1) return "Only offer for this SKU"
  if (mine <= 0 || lowest === null) return "Not priced"
  if (mine <= lowest) return "Winning — lowest price"
  return `Behind — lowest is ${fmtCents(lowest)}`
}

export default function BuyBoxPage() {
  const { data, loading, error, reload } = useSellerApi<ProductsData>("/api/seller/products")
  const [busyId, setBusyId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  // Match the Buy Box price (§D.6): post the lowest live price for
  // the SKU as this listing's price, through the same PATCH the
  // listing editor uses. Only offered when the seller is actually
  // behind a real lowest price.
  const matchLowest = async (r: Record<string, unknown>) => {
    const lowest = r.lowest_price_cents != null ? Number(r.lowest_price_cents) : null
    if (lowest === null || lowest <= 0) return
    setBusyId(String(r.id))
    setNotice(null)
    try {
      const res = await fetch(`/api/seller/products/${String(r.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ price_cents: lowest }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok || d.error) throw new Error(d.error || "Price update failed")
      setNotice(`Matched the lowest price (${fmtCents(lowest)}) for “${field(r, "name") || "your listing"}”.`)
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Price update failed")
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Buy Box"
        description="Your offers as the buy box evaluates them: price, listing state, and your standing against every other offer for the same SKU."
      />
      {notice && <p className="rounded-lg bg-muted px-4 py-2 text-sm">{notice}</p>}
      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : data.products.length === 0 ? (
        <SellerEmptyState
          icon={Trophy}
          title="No offers in the buy box yet"
          description="Once you have live listings, each offer's price and standing show here. Competitive price, fast shipping, and strong performance metrics win the box."
          actionLabel="Create a listing"
          actionHref="/seller/catalog/listings/new/single"
        />
      ) : (
        <SellerTable
          columns={[
            { key: "name", label: "Listing", render: (r) => field(r, "name") || "Untitled listing" },
            { key: "sku", label: "SKU", render: (r) => field(r, "sku") },
            { key: "price_cents", label: "Your price", render: (r) => fmtCents(r.price_cents) },
            {
              key: "offers_count",
              label: "Offers for SKU",
              render: (r) => (r.offers_count != null ? String(r.offers_count) : "—"),
            },
            {
              key: "lowest_price_cents",
              label: "Lowest price",
              render: (r) => (r.lowest_price_cents != null ? fmtCents(r.lowest_price_cents) : "—"),
            },
            { key: "standing", label: "Standing", render: (r) => standing(r) },
            { key: "status", label: "Listing state", render: (r) => <StatusPill status={field(r, "status")} /> },
            {
              key: "match",
              label: "",
              render: (r) => {
                const offers = Number(r.offers_count ?? 0)
                const mine = Number(r.price_cents ?? 0)
                const lowest = r.lowest_price_cents != null ? Number(r.lowest_price_cents) : null
                const behind = offers > 1 && lowest !== null && lowest > 0 && mine > lowest
                if (!behind) return null
                return (
                  <button
                    type="button"
                    onClick={() => matchLowest(r)}
                    disabled={busyId === String(r.id)}
                    className="rounded-lg bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                  >
                    {busyId === String(r.id) ? "Matching…" : `Match lowest (${fmtCents(lowest)})`}
                  </button>
                )
              },
            },
          ]}
          rows={data.products}
          empty="No listings."
        />
      )}
      <p className="text-xs text-muted-foreground">
        Standing is computed live from the catalog: offers are matched by exact SKU, and the lowest
        price is the minimum current price across those offers. The platform does not track
        off-site (external) competitor prices, so matching targets this marketplace&apos;s lowest
        live offer for the SKU. Buy-box share measurements appear under Analytics → Pricing
        Insights once the platform&apos;s measurement jobs record them.
      </p>
    </div>
  )
}
