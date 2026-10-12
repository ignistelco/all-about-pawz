'use client'

import Link from "next/link"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  Truck,
  PackagePlus,
  Package,
  Star,
  Scale,
  Trophy,
  Zap,
  Megaphone,
  Wand2,
  Flame,
  MessageSquareHeart,
  ArrowRight,
  Rocket,
} from "lucide-react"

const PROGRAMS = [
  {
    id: "fulfill-with-pawz",
    icon: Truck,
    name: "Fulfill with Pawz",
    desc: "Let Pawz handle storage, packing, and shipping for faster delivery and better buy-box placement.",
  },
  {
    id: "restock-wfs",
    icon: PackagePlus,
    name: "Restock WFS",
    desc: "Keep Pawz fulfillment centers stocked so your offers stay eligible for fast-shipping badges.",
  },
  {
    id: "restock-seller-fulfilled",
    icon: Package,
    name: "Restock Seller-Fulfilled",
    desc: "Replenish your own inventory before stock runs out to avoid lost sales and ranking drops.",
  },
  {
    id: "customer-favorites",
    icon: Star,
    name: "Customer Favorites",
    desc: "Highlight top-rated products to buyers browsing bestsellers and curated collections.",
  },
  {
    id: "match-price",
    icon: Scale,
    name: "Match Price",
    desc: "Stay competitive by aligning your prices with the lowest competing offers on shared listings.",
  },
  {
    id: "match-buy-box",
    icon: Trophy,
    name: "Match Buy Box",
    desc: "Position your offers to win the buy box with competitive pricing, fast shipping, and strong seller metrics.",
  },
  {
    id: "AutoPrice",
    icon: Zap,
    name: "AutoPrice",
    desc: "Automatically adjust prices within guardrails you set to stay competitive around the clock.",
  },
  {
    id: "sem",
    icon: Megaphone,
    name: "Sponsored Placement (SEM)",
    desc: "Promote your products in search results and on product pages with sponsored placements.",
  },
  {
    id: "genai-edit",
    icon: Wand2,
    name: "GenAI Listing Editor",
    desc: "Use AI-assisted tools to improve titles, descriptions, and imagery across your catalog.",
  },
  {
    id: "flash-deals",
    icon: Flame,
    name: "Flash Deals",
    desc: "Run time-limited discounts that get featured placement during promotional events.",
  },
  {
    id: "review-incentives",
    icon: MessageSquareHeart,
    name: "Review Incentives",
    desc: "Encourage authentic buyer reviews with post-purchase follow-up programs that stay within policy.",
  },
]

export default function SuccessHubPage() {
  return (
    <div>
      <SellerPageHeader
        title="Success Hub"
        description="Programs and tools that help you grow sales, win the buy box, and keep customers happy."
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {PROGRAMS.map((p) => (
          <Link
            key={p.id}
            href={`/seller/analytics/success-hub/${p.id}`}
            className="group rounded-xl border bg-card p-5 transition hover:shadow-md"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-muted">
                <p.icon className="h-5 w-5 text-muted-foreground group-hover:text-foreground" />
              </div>
              <span className="font-semibold">{p.name}</span>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">{p.desc}</p>
            <span className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary group-hover:underline">
              Learn more <ArrowRight className="h-4 w-4" />
            </span>
          </Link>
        ))}
      </div>
      <div className="mt-8 flex items-center gap-3 rounded-xl border bg-card p-5">
        <Rocket className="h-5 w-5 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">
          More growth programs will be added here over time. Recommendations are informational and
          never guarantee placement or sales.
        </p>
      </div>
    </div>
  )
}
