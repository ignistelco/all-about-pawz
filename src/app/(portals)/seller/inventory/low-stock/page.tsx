'use client'

// Low stock — a filtered view over the seller's real inventory:
// SKUs at or below the seller's low-stock threshold, sorted emptiest
// first. The threshold is the seller's own setting
// (seller_inventory_settings, served by /api/seller/inventory as
// lowStockThreshold; platform default 5) and is settable right here —
// saving POSTs set_low_stock_threshold, which persists it and
// recomputes replenishment recommendations under it.

import { useState } from "react"
import Link from "next/link"
import { AlertTriangle } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  sellerPost,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface InventoryData {
  inventory: Record<string, unknown>[]
  lowStockThreshold?: number
}

interface CatalogData {
  listings: Record<string, unknown>[]
}

const DEFAULT_THRESHOLD = 5

export default function LowStockPage() {
  const inv = useSellerApi<InventoryData>("/api/seller/inventory")
  const cat = useSellerApi<CatalogData>("/api/seller/catalog")
  const [thresholdInput, setThresholdInput] = useState("")
  const [savingThreshold, setSavingThreshold] = useState(false)
  const [thresholdNotice, setThresholdNotice] = useState<string | null>(null)

  if (inv.loading || cat.loading) return <SellerLoading label="Checking stock levels…" />
  if (inv.error || !inv.data) return <SellerLoadError error={inv.error || "Failed to load"} />

  const threshold =
    typeof inv.data.lowStockThreshold === "number" ? inv.data.lowStockThreshold : DEFAULT_THRESHOLD

  const saveThreshold = async () => {
    const v = Number(thresholdInput)
    if (!Number.isInteger(v) || v < 0) {
      setThresholdNotice("Enter a whole number of 0 or more.")
      return
    }
    setSavingThreshold(true)
    setThresholdNotice(null)
    try {
      await sellerPost("/api/seller/inventory", {
        action: "set_low_stock_threshold",
        low_stock_threshold: v,
      })
      setThresholdInput("")
      setThresholdNotice(`Low-stock threshold set to ${v}. Replenishment recommendations were recomputed under it.`)
      inv.reload()
    } catch (e) {
      setThresholdNotice(e instanceof Error ? e.message : "Failed to save threshold")
    } finally {
      setSavingThreshold(false)
    }
  }

  const titleFor = (listingId: unknown) => {
    const l = (cat.data?.listings || []).find((x) => String(x.id) === String(listingId))
    return l ? { title: String(l.title || "Listing"), sku: String(l.sku || "—") } : { title: "Listing", sku: "—" }
  }

  const low = inv.data.inventory
    .filter((r) => Number(r.available ?? 0) <= threshold)
    .sort((a, b) => Number(a.available ?? 0) - Number(b.available ?? 0))
    .map((r) => ({ ...r, _title: titleFor(r.listing_id).title, _sku: titleFor(r.listing_id).sku }))

  return (
    <div className="space-y-4">
      <div className="rounded-xl border bg-card p-4">
        <h2 className="font-semibold">Low-stock threshold</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">
          SKUs at or below <span className="font-medium text-foreground">{threshold}</span> available
          units count as low stock — here, on the inventory overview, and in replenishment
          recommendations. The platform default is {DEFAULT_THRESHOLD}; set your own to match how
          you restock.
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-muted-foreground">Threshold (units)</span>
            <input
              type="number"
              min={0}
              step={1}
              value={thresholdInput}
              onChange={(e) => setThresholdInput(e.target.value)}
              placeholder={String(threshold)}
              className="w-32 rounded-lg border bg-background px-3 py-2 text-sm"
            />
          </label>
          <button
            type="button"
            onClick={saveThreshold}
            disabled={savingThreshold || thresholdInput === ""}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {savingThreshold ? "Saving…" : "Save threshold"}
          </button>
        </div>
        {thresholdNotice && <p className="mt-3 rounded-lg bg-muted px-4 py-2 text-sm">{thresholdNotice}</p>}
      </div>

    <SellerTable
      rows={low}
      empty={
        <div className="rounded-xl border bg-card p-6">
          <SellerEmptyState
            icon={AlertTriangle}
            title="Nothing running low"
            description={`SKUs at ${threshold} or fewer available units will show up here so you can restock before they sell out.`}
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
    </div>
  )
}
