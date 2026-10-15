'use client'

// Low stock — a filtered view over the seller's real inventory:
// SKUs at 5 or fewer available units, sorted emptiest first.

import Link from "next/link"
import { AlertTriangle } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface InventoryData {
  inventory: Record<string, unknown>[]
}

interface CatalogData {
  listings: Record<string, unknown>[]
}

const LOW_THRESHOLD = 5

export default function LowStockPage() {
  const inv = useSellerApi<InventoryData>("/api/seller/inventory")
  const cat = useSellerApi<CatalogData>("/api/seller/catalog")

  if (inv.loading || cat.loading) return <SellerLoading label="Checking stock levels…" />
  if (inv.error || !inv.data) return <SellerLoadError error={inv.error || "Failed to load"} />

  const titleFor = (listingId: unknown) => {
    const l = (cat.data?.listings || []).find((x) => String(x.id) === String(listingId))
    return l ? { title: String(l.title || "Listing"), sku: String(l.sku || "—") } : { title: "Listing", sku: "—" }
  }

  const low = inv.data.inventory
    .filter((r) => Number(r.available ?? 0) <= LOW_THRESHOLD)
    .sort((a, b) => Number(a.available ?? 0) - Number(b.available ?? 0))
    .map((r) => ({ ...r, _title: titleFor(r.listing_id).title, _sku: titleFor(r.listing_id).sku }))

  return (
    <SellerTable
      rows={low}
      empty={
        <div className="rounded-xl border bg-card p-6">
          <SellerEmptyState
            icon={AlertTriangle}
            title="Nothing running low"
            description={`SKUs at ${LOW_THRESHOLD} or fewer available units will show up here so you can restock before they sell out.`}
          />
        </div>
      }
      columns={[
        { header: "SKU", cell: (r) => String(r._sku) },
        { header: "Product", cell: (r) => <span className="font-medium">{String(r._title)}</span> },
        { header: "Available", cell: (r) => <span className="font-semibold">{String(r.available ?? 0)}</span> },
        { header: "Reserved", cell: (r) => String(r.reserved ?? 0) },
        {
          header: "Action",
          cell: () => (
            <Link href="/seller/inventory/stock" className="font-medium text-primary hover:underline">
              Update stock
            </Link>
          ),
        },
      ]}
    />
  )
}
