'use client'

// Suppressions — listings hidden from the storefront, read from
// seller_listings where the platform recorded a suppression_reason
// (data-graph B2: the reason must be visible to the seller). This page
// previously asserted the seller had no suppressed listings without
// reading anything.

import { EyeOff } from "lucide-react"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  StatusPill,
  fmtDollars,
  field,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface CatalogData {
  listings: Record<string, unknown>[]
}

export default function CatalogSuppressionPage() {
  const { data, loading, error } = useSellerApi<CatalogData>("/api/seller/catalog")

  if (loading) return <SellerLoading label="Loading suppressed listings…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  const suppressed = data.listings.filter(
    (l) => l.suppression_reason || String(l.status || "").toLowerCase() === "suppressed",
  )

  if (suppressed.length === 0) {
    return (
      <SellerLeafEmpty
        icon={EyeOff}
        title="No suppressed listings"
        description="Listings that violate platform policy or fail compliance checks are hidden from the storefront and appear here with the reason recorded by the platform. You have no suppressed listings."
      />
    )
  }

  return (
    <SellerTable
      rows={suppressed}
      empty={<></>}
      columns={[
        { header: "Listing", cell: (l) => <span className="font-medium">{field(l, "title")}</span> },
        { header: "SKU", cell: (l) => field(l, "sku") },
        { header: "Price", cell: (l) => fmtDollars(l.price) },
        { header: "Status", cell: (l) => <StatusPill value={l.status} /> },
        {
          header: "Suppression reason",
          cell: (l) => <span className="text-muted-foreground">{field(l, "suppression_reason")}</span>,
        },
      ]}
    />
  )
}
