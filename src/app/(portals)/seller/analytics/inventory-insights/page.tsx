'use client'

// Inventory insights — live stock posture from the seller's real
// inventory rows (via /api/seller/inventory) plus recorded inventory
// measurements.

import { FactsView } from "../_components/FactsView"
import { useSellerApi } from "@/components/pawz/seller/SellerData"

type InvData = { inventory: Record<string, unknown>[] }

function StockPosture() {
  const { data } = useSellerApi<InvData>("/api/seller/inventory")
  if (!data) return null
  const rows = data.inventory
  const units = rows.reduce((s, r) => s + (Number(r.available) || 0), 0)
  const low = rows.filter((r) => (Number(r.available) || 0) <= 5).length
  const out = rows.filter((r) => (Number(r.available) || 0) === 0).length
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {[
        { label: "Tracked listings", value: String(rows.length) },
        { label: "Units available", value: units.toLocaleString() },
        { label: "Low stock (≤5)", value: String(low) },
        { label: "Out of stock", value: String(out) },
      ].map((c) => (
        <div key={c.label} className="rounded-xl border bg-card p-5">
          <p className="text-sm text-muted-foreground">{c.label}</p>
          <p className="mt-2 text-3xl font-bold tracking-tight">{c.value}</p>
        </div>
      ))}
    </div>
  )
}

export default function InventoryInsightsPage() {
  return (
    <FactsView
      title="Inventory Insights"
      description="Stock health, sell-through, and replenishment signals."
      needles={["inventory", "stock", "sell_through", "sellthrough", "days_of_supply"]}
      emptyTitle="No measured inventory facts yet"
      emptyDescription="Your live stock posture above is real. Sell-through and days-of-supply measurements appear here once the platform's measurement jobs have recorded them."
    >
      <StockPosture />
    </FactsView>
  )
}
