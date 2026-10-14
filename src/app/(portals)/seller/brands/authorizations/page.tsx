'use client'

// Authorizations — the seller's brand authorizations
// (seller_brand_authorizations): which brands they may sell, under
// what type of authorization, its validity window, and review state.
// Admin grants and reviews these; the seller sees the decision here
// (data graph leg B4: brand status reaches the seller).

import { ShieldCheck } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, SellerTable, useSellerApi,
} from "@/components/pawz/seller/SellerData"
import { AUTH_COLUMNS } from "../_components/AuthColumns"

type BrandsData = { authorizations: Record<string, unknown>[] }

export default function BrandAuthorizationsPage() {
  const { data, loading, error } = useSellerApi<BrandsData>("/api/seller/brands")

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Authorizations"
        description="Your standing permission to sell each brand — granted and reviewed by the platform."
      />
      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : data.authorizations.length === 0 ? (
        <SellerEmptyState
          icon={ShieldCheck}
          title="No brand authorizations yet"
          description="If you sell brands you don't own, the platform records your authorization here — with its type, validity, and review state. Authorizations are requested during onboarding (Step 4) with your brand evidence."
        />
      ) : (
        <SellerTable columns={AUTH_COLUMNS} rows={data.authorizations} empty="No authorizations." />
      )}
    </div>
  )
}
