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
  const { data, loading, error } = useSellerApi<ProductsData>("/api/seller/products")

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Buy Box"
        description="Your offers as the buy box evaluates them: price, listing state, and your standing against every other offer for the same SKU."
      />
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
          ]}
          rows={data.products}
          empty="No listings."
        />
      )}
      <p className="text-xs text-muted-foreground">
        Standing is computed live from the catalog: offers are matched by exact SKU, and the lowest
        price is the minimum current price across those offers. Buy-box share measurements appear
        under Analytics → Pricing Insights once the platform&apos;s measurement jobs record them.
      </p>
    </div>
  )
}
