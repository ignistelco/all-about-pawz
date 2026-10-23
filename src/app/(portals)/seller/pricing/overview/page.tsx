'use client'

// Pricing overview — live counts from the seller's pricing record
// (strategies + AutoPrice rules), promotions, and listings.

import Link from "next/link"
import { BadgeDollarSign, Sparkles, Tag, Trophy } from "lucide-react"
import { SellerLoadError, SellerLoading, useSellerApi } from "@/components/pawz/seller/SellerData"

type PricingData = { strategies: Record<string, unknown>[]; autopriceRules: Record<string, unknown>[] }
type PromoData = { promotions: Record<string, unknown>[] }
type ProductsData = { products: Record<string, unknown>[] }

export default function PricingOverviewPage() {
  const pricing = useSellerApi<PricingData>("/api/seller/pricing")
  const promos = useSellerApi<PromoData>("/api/seller/promotions")
  const products = useSellerApi<ProductsData>("/api/seller/products")

  const loading = pricing.loading || promos.loading || products.loading
  const activeRules = (pricing.data?.autopriceRules ?? []).filter((r) => r.is_active !== false).length
  const activeStrategies = (pricing.data?.strategies ?? []).filter((s) => s.is_active !== false).length

  const CARDS = [
    {
      icon: BadgeDollarSign,
      title: "Pricing rules",
      desc: "Your strategies and AutoPrice rules in one place.",
      stat: pricing.data ? `${activeStrategies} strategies · ${activeRules} rules active` : "—",
      href: "/seller/pricing/rules",
    },
    {
      icon: Sparkles,
      title: "AutoPrice",
      desc: "Rules that adjust your prices inside guardrails you set.",
      stat: pricing.data ? `${activeRules} active` : "—",
      href: "/seller/pricing/autoprice",
    },
    {
      icon: Trophy,
      title: "Buy Box",
      desc: "Your listings and the prices they carry into the buy box.",
      stat: products.data ? `${products.data.products.length} listings` : "—",
      href: "/seller/pricing/buy-box",
    },
    {
      icon: Tag,
      title: "Promotions",
      desc: "Your promotions and the platform campaigns open to you.",
      stat: promos.data ? `${promos.data.promotions.length} campaigns live` : "—",
      href: "/seller/promotions/pricing",
    },
  ]

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Compete on price with rules, not guesswork</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Set guardrails once and let AutoPrice keep your listings competitive, track buy-box position,
          and run promotions from the same record.
        </p>
      </div>
      {loading ? (
        <SellerLoading />
      ) : pricing.error || promos.error || products.error ? (
        // Every card on this page is a count from one of these three
        // reads; a failed read is an error state, never a "—" stat
        // dressed as data. (Census fix, 2026-10-23.)
        <SellerLoadError error={pricing.error || promos.error || products.error} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {CARDS.map((c) => (
            <Link key={c.title} href={c.href} className="rounded-xl border bg-card p-5 transition-colors hover:bg-muted/40">
              <span className="flex items-center gap-2">
                <c.icon className="h-5 w-5 text-primary" />
                <span className="font-semibold">{c.title}</span>
              </span>
              <span className="mt-2 block text-sm text-muted-foreground">{c.desc}</span>
              <span className="mt-3 block text-sm font-medium">{c.stat}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
