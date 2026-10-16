'use client'

// Inventory overview — real counts computed from the seller's
// seller_inventory rows: total SKUs, in-stock, low (at or below the
// seller's low-stock threshold — seller_inventory_settings, served as
// lowStockThreshold; platform default 5), and out-of-stock. No
// hardcoded zeros.

import Link from "next/link"
import { Boxes, CheckCircle2, AlertTriangle, XCircle } from "lucide-react"
import { SellerLoading, SellerLoadError, useSellerApi } from "@/components/pawz/seller/SellerData"

interface InventoryData {
  inventory: Record<string, unknown>[]
  lowStockThreshold?: number
}

const LINKS = [
  { label: "Update stock levels", href: "/seller/inventory/stock", description: "Edit on-hand quantities for your SKUs." },
  { label: "Review replenishment", href: "/seller/inventory/replenishment", description: "Reorder recommendations from your sales velocity." },
  { label: "Create WFS inbound shipment", href: "/seller/inventory/wfs-inbound", description: "Send inventory to the WFS warehouse." },
  { label: "Check low stock", href: "/seller/inventory/low-stock", description: "Items that need restocking soon." },
]

const DEFAULT_THRESHOLD = 5

export default function InventoryOverviewPage() {
  const { data, loading, error } = useSellerApi<InventoryData>("/api/seller/inventory")

  if (loading) return <SellerLoading label="Loading your inventory…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  const LOW_THRESHOLD =
    typeof data.lowStockThreshold === "number" ? data.lowStockThreshold : DEFAULT_THRESHOLD

  const rows = data.inventory
  const inStock = rows.filter((r) => Number(r.available ?? 0) > LOW_THRESHOLD).length
  const low = rows.filter((r) => {
    const a = Number(r.available ?? 0)
    return a > 0 && a <= LOW_THRESHOLD
  }).length
  const out = rows.filter((r) => Number(r.available ?? 0) <= 0).length

  const stats = [
    { label: "Total SKUs", value: String(rows.length), icon: Boxes },
    { label: "In Stock", value: String(inStock), icon: CheckCircle2 },
    { label: "Low Stock", value: String(low), icon: AlertTriangle },
    { label: "Out of Stock", value: String(out), icon: XCircle },
  ]

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="rounded-xl border bg-card p-5">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <s.icon className="h-4 w-4" /> {s.label}
            </div>
            <p className="mt-2 text-3xl font-bold tracking-tight">{s.value}</p>
          </div>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">
        Low stock is {LOW_THRESHOLD} or fewer available units — your low-stock threshold, settable
        under Check low stock. Counts come from your live inventory records.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {LINKS.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className="rounded-xl border bg-card p-4 transition-colors hover:bg-muted/40"
          >
            <p className="font-medium">{l.label}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">{l.description}</p>
          </Link>
        ))}
      </div>
    </div>
  )
}
