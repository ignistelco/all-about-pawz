'use client'

// Suppressions — listings hidden from the storefront. The store, per
// both trees, is the reason recorded on the listing itself
// (listings.suppression_reason → policies): the API serves the seller's
// suppressed set straight from that column (suppression_reason set),
// with the listing's status and when the record last changed. This page
// previously filtered a general listing page client-side and, before
// that, asserted the seller had no suppressed listings without reading
// anything. Suppressions are the platform's act — the seller cannot
// lift one here — but every row carries the appeal path: the
// governance appeal (Governance → Appeals, POST
// /api/seller/governance/appeals, which files into seller_appeals for
// the admin Trust & Safety queue) against the violation recorded for
// the suppression.

import Link from "next/link"
import { EyeOff } from "lucide-react"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  StatusPill,
  fmtDate,
  fmtDollars,
  field,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface CatalogData {
  suppressedListings: Record<string, unknown>[]
}

export default function CatalogSuppressionPage() {
  const { data, loading, error } = useSellerApi<CatalogData>("/api/seller/catalog")

  if (loading) return <SellerLoading label="Loading suppressed listings…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  const suppressed = Array.isArray(data.suppressedListings) ? data.suppressedListings : []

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
        { header: "Recorded", cell: (l) => fmtDate(l.updated_at) },
        {
          header: "Appeal",
          cell: () => (
            <Link href="/seller/governance/appeals" className="font-medium text-primary hover:underline">
              Appeal this suppression
            </Link>
          ),
        },
      ]}
    />
  )
}
