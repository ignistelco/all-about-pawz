'use client'

// Pricing insights — the seller's real price posture computed from
// their own listings (via /api/seller/pricing + products), plus any
// recorded pricing measurements.

import { FactsView } from "../_components/FactsView"
import { fmtCents, useSellerApi } from "@/components/pawz/seller/SellerData"

type ProductsData = { products: Record<string, unknown>[] }

function PricePosture() {
  const { data } = useSellerApi<ProductsData>("/api/seller/products")
  if (!data || data.products.length === 0) return null
  const prices = data.products
    .map((p) => Number(p.price_cents) || 0)
    .filter((n) => n > 0)
  if (prices.length === 0) return null
  const avg = prices.reduce((s, n) => s + n, 0) / prices.length
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {[
        { label: "Priced listings", value: String(prices.length) },
        { label: "Lowest price", value: fmtCents(Math.min(...prices)) },
        { label: "Average price", value: fmtCents(Math.round(avg)) },
        { label: "Highest price", value: fmtCents(Math.max(...prices)) },
      ].map((c) => (
        <div key={c.label} className="rounded-xl border bg-card p-5">
          <p className="text-sm text-muted-foreground">{c.label}</p>
          <p className="mt-2 text-3xl font-bold tracking-tight">{c.value}</p>
        </div>
      ))}
    </div>
  )
}

export default function PricingInsightsPage() {
  return (
    <FactsView
      title="Pricing Insights"
      description="How your prices sit — competitiveness, buy-box position, and repricing signals."
      needles={["price", "pricing", "buy_box", "buybox", "repric"]}
      emptyTitle="No measured pricing facts yet"
      emptyDescription="Your price posture above is computed from your live listings. Competitiveness and buy-box measurements appear here once the platform's measurement jobs have recorded them."
    >
      <PricePosture />
    </FactsView>
  )
}
