'use client'

// Brand registry — brands this seller owns (brands.owner_seller_id)
// and the brand names carried across their listings.

import { Award } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, SellerTable, StatusPill, field, useSellerApi,
} from "@/components/pawz/seller/SellerData"

type BrandsData = {
  ownedBrands: Record<string, unknown>[]
  listingBrands: string[]
}

export default function BrandRegistryPage() {
  const { data, loading, error } = useSellerApi<BrandsData>("/api/seller/brands")

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Brand registry"
        description="Brands registered to your seller account, and the brands your listings carry."
      />
      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : (
        <>
          <section className="space-y-3">
            <h3 className="font-semibold">Brands you own</h3>
            {data.ownedBrands.length === 0 ? (
              <SellerEmptyState
                icon={Award}
                title="No brands registered to you yet"
                description="When a brand is registered with you as its owner — through onboarding or a brand application — it appears here with its catalog size and wholesale status."
              />
            ) : (
              <SellerTable
                columns={[
                  { key: "name", label: "Brand", render: (r) => field(r, "name") || "Brand" },
                  { key: "status", label: "Status", render: (r) => <StatusPill status={field(r, "status")} /> },
                  { key: "product_count", label: "Products", render: (r) => String(r.product_count ?? 0) },
                  { key: "wholesale_confirmed", label: "Wholesale", render: (r) => (r.wholesale_confirmed ? "Confirmed" : "Not confirmed") },
                ]}
                rows={data.ownedBrands}
                empty="No owned brands."
              />
            )}
          </section>
          <section className="space-y-3">
            <h3 className="font-semibold">Brands on your listings</h3>
            {data.listingBrands.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                None yet — the brand names on your listings will be listed here. Selling a brand that
                isn't yours requires an authorization (see Authorizations).
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {data.listingBrands.map((b) => (
                  <span key={b} className="rounded-full border px-3 py-1 text-sm">{b}</span>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}
