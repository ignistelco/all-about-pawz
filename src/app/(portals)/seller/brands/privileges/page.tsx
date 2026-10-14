'use client'

// Brand privileges — what the seller's authorizations let them do,
// by authorization type. Privileges flow from the authorization
// record itself: an approved authorization of a type carries that
// type's privileges; anything else carries none.

import { KeyRound } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, SellerTable, field, useSellerApi,
} from "@/components/pawz/seller/SellerData"
import { AUTH_COLUMNS } from "../_components/AuthColumns"

type BrandsData = { authorizations: Record<string, unknown>[] }

// Keys are the store's own vocabulary (seller_brand_authorizations
// .authorization_type CHECK: brand_owner | authorized_reseller |
// distributor) — the previous keys (owner/manufacturer/reseller/
// authorized_dealer) matched none of them, so two of the three real
// types rendered no privilege text.
const TYPE_PRIVILEGES: Record<string, string> = {
  brand_owner: "Full brand control: list, price, and manage every product under the brand.",
  authorized_reseller: "Resell the brand's products purchased through authorized channels.",
  distributor: "Sell the brand's products through distribution, within the authorized territory and window.",
}

export default function BrandPrivilegesPage() {
  const { data, loading, error } = useSellerApi<BrandsData>("/api/seller/brands")
  const approved = (data?.authorizations ?? []).filter((a) => field(a, "status") === "approved")

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Privileges"
        description="What each of your brand authorizations allows you to do."
      />
      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : data.authorizations.length === 0 ? (
        <SellerEmptyState
          icon={KeyRound}
          title="No privileges yet"
          description="Privileges come with brand authorizations. Once the platform approves an authorization for a brand, the privileges it carries will be listed here."
        />
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {[...new Set(approved.map((a) => field(a, "authorization_type") || "authorized"))].map((type) => (
              <div key={type} className="rounded-xl border bg-card p-5">
                <p className="font-semibold capitalize">{type.replace(/_/g, " ")}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {TYPE_PRIVILEGES[type] || "Sell the brand's products under the terms of the approved authorization."}
                </p>
                <p className="mt-3 text-sm">
                  Active on {approved.filter((a) => (field(a, "authorization_type") || "authorized") === type).length} brand(s)
                </p>
              </div>
            ))}
            {approved.length === 0 && (
              <p className="text-sm text-muted-foreground">
                No approved authorizations yet — privileges activate when an authorization is approved.
              </p>
            )}
          </div>
          <SellerTable columns={AUTH_COLUMNS} rows={data.authorizations} empty="No authorizations." />
        </div>
      )}
    </div>
  )
}
