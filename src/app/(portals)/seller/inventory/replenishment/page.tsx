'use client'

// Replenishment — the platform's reorder recommendations for this
// seller (seller_replenishment_recommendations), produced by
// lib/sellers/replenishment.ts from live stock under the seller's
// low-stock threshold (seller_inventory_settings; platform default 5,
// served here as lowStockThreshold). No demand series is recorded for
// a seller's SKUs, so forecast demand honestly renders "—".

import { useState } from "react"
import { BrainCircuit } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  StatusPill,
  field,
  sellerPost,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface InventoryData {
  recommendations: Record<string, unknown>[]
  lowStockThreshold?: number
}

export default function InventoryReplenishmentPage() {
  const { data, loading, error, reload } = useSellerApi<InventoryData>("/api/seller/inventory")
  const [recomputing, setRecomputing] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  if (loading) return <SellerLoading label="Loading recommendations…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  // Recommendations are computed from live stock (available ≤ 5, the
  // platform's low-stock rule) when this data loads; this button runs
  // the same computation on demand via the inventory POST.
  const recompute = async () => {
    setRecomputing(true)
    setNotice(null)
    try {
      const res = await sellerPost("/api/seller/inventory", {
        action: "recompute_recommendations",
      })
      setNotice(
        `Recomputed from your stock: ${Number(res.lowCount ?? 0)} low SKU(s), ` +
          `${Number(res.created ?? 0)} new, ${Number(res.refreshed ?? 0)} updated, ` +
          `${Number(res.resolved ?? 0)} resolved.`,
      )
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Recompute failed")
    } finally {
      setRecomputing(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Recommendations come from your live stock: any SKU at{" "}
          {typeof data.lowStockThreshold === "number" ? data.lowStockThreshold : 5} or fewer
          available units gets a restock suggestion to bring it back above your low-stock
          threshold (settable under Check low stock).
        </p>
        <button
          type="button"
          onClick={recompute}
          disabled={recomputing}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {recomputing ? "Recomputing…" : "Recompute now"}
        </button>
      </div>
      {notice && <p className="rounded-md bg-muted px-4 py-2 text-sm">{notice}</p>}
      <SellerTable
      rows={data.recommendations}
      empty={
        <div className="rounded-xl border bg-card p-6">
          <SellerEmptyState
            icon={BrainCircuit}
            title="No replenishment recommendations"
            description="Reorder suggestions based on demand, lead time, and stock coverage will appear here once your inventory is live and selling."
          />
        </div>
      }
      columns={[
        { header: "SKU", cell: (r) => <span className="font-medium">{field(r, "sku")}</span> },
        { header: "Recommended qty", cell: (r) => field(r, "recommended_qty") },
        { header: "Forecast demand", cell: (r) => field(r, "forecast_demand") },
        { header: "Reason", cell: (r) => <span className="text-muted-foreground">{field(r, "reason")}</span> },
        { header: "Status", cell: (r) => <StatusPill value={r.status} /> },
      ]}
      />
    </div>
  )
}
