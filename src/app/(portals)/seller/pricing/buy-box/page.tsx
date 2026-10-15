'use client'

// Buy Box — there is no separate buy-box table: the box is won on
// the storefront from the offer itself. This surface shows the
// seller's own offers as the box sees them — listing, price, and
// review state — from the live catalog record.

import { Trophy } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, SellerTable, StatusPill, field, fmtCents, useSellerApi,
} from "@/components/pawz/seller/SellerData"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"

type ProductsData = { products: Record<string, unknown>[] }

export default function BuyBoxPage() {
  const { data, loading, error } = useSellerApi<ProductsData>("/api/seller/products")

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Buy Box"
        description="Your offers as the buy box evaluates them: price, listing state, and review standing."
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
            { key: "price_cents", label: "Your price", render: (r) => fmtCents(r.price_cents) },
            { key: "status", label: "Listing state", render: (r) => <StatusPill status={field(r, "status")} /> },
          ]}
          rows={data.products}
          empty="No listings."
        />
      )}
      <p className="text-xs text-muted-foreground">
        Buy-box share measurements appear under Analytics → Pricing Insights once the platform's measurement jobs record them.
      </p>
    </div>
  )
}
