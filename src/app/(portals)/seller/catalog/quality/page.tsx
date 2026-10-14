'use client'

// Listing quality — per-listing health from seller_listings.health_score
// (recorded by the platform's listing review), worst first so the
// listings that need work surface at the top. The explainer of what
// quality covers stays; the scores are the seller's real rows.

import { Gauge } from "lucide-react"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  StatusPill,
  field,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface CatalogData {
  listings: Record<string, unknown>[]
}

export default function CatalogQualityPage() {
  const { data, loading, error } = useSellerApi<CatalogData>("/api/seller/catalog")

  if (loading) return <SellerLoading label="Loading listing quality…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  const scored = data.listings
    .filter((l) => l.health_score !== null && l.health_score !== undefined)
    .sort((a, b) => Number(a.health_score) - Number(b.health_score))

  return (
    <div className="space-y-6">
      {scored.length === 0 ? (
        <SellerLeafEmpty
          icon={Gauge}
          title="No quality scores yet"
          description="Listing quality measures how complete and discoverable each listing is. Scores are recorded when the platform reviews your listings — none have been scored yet."
        />
      ) : (
        <SellerTable
          rows={scored}
          empty={<></>}
          columns={[
            { header: "Listing", cell: (l) => <span className="font-medium">{field(l, "title")}</span> },
            { header: "SKU", cell: (l) => field(l, "sku") },
            {
              header: "Health score",
              cell: (l) => <span className="font-semibold">{String(l.health_score)}</span>,
            },
            { header: "Status", cell: (l) => <StatusPill value={l.status} /> },
          ]}
        />
      )}
      <div className="rounded-xl border bg-card p-5">
        <h3 className="font-semibold">What listing quality covers</h3>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Completeness of required fields (title, description, images, price)</li>
          <li>Image quality and count per listing</li>
          <li>Correct category assignment</li>
          <li>Attribute coverage for variant-eligible listings</li>
          <li>Policy-sensitive content flags before review</li>
        </ul>
      </div>
    </div>
  )
}
