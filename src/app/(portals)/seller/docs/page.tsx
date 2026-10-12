"use client"

import { useState } from "react"
import { BookOpen, Search } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"

// No seller help articles exist yet — categories are structural placeholders with zero articles.
const CATEGORIES = [
  { id: "getting-started", label: "Getting Started", description: "Onboarding, account setup, and first steps." },
  { id: "listings", label: "Listings & Catalog", description: "Creating and managing product listings." },
  { id: "orders", label: "Orders & Fulfillment", description: "Processing orders, shipping, and tracking." },
  { id: "payments", label: "Payments & Payouts", description: "Fees, payout schedules, and refunds." },
  { id: "policies", label: "Policies & Compliance", description: "Marketplace rules and requirements." },
  { id: "troubleshooting", label: "Troubleshooting", description: "Fixing common problems." },
]

export default function DocsPage() {
  const [query, setQuery] = useState("")

  const filtered = CATEGORIES.filter(
    (c) =>
      c.label.toLowerCase().includes(query.toLowerCase()) ||
      c.description.toLowerCase().includes(query.toLowerCase())
  )

  return (
    <div className="mx-auto max-w-4xl">
      <SellerPageHeader
        title="Seller Help Center"
        description="Guides and articles for selling on All About Pawz."
      />

      <div className="relative mb-6">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search help articles…"
          className="w-full rounded-md border bg-card py-2.5 pl-9 pr-3 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
        />
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border bg-card p-6">
          <SellerEmptyState
            icon={Search}
            title="No results"
            description={`Nothing matches "${query}". Try a different search term.`}
          />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((c) => (
            <div key={c.id} className="rounded-xl border bg-card p-5">
              <p className="font-semibold">{c.label}</p>
              <p className="mt-1 text-sm text-muted-foreground">{c.description}</p>
              <p className="mt-3 text-xs text-muted-foreground">0 articles</p>
            </div>
          ))}
        </div>
      )}

      <div className="mt-8 rounded-xl border bg-card p-6">
        <SellerEmptyState
          icon={BookOpen}
          title="Seller articles coming soon"
          description="Seller-specific help articles aren't published yet. In the meantime, the general help center may answer your question."
          actionLabel="Visit help center"
          actionHref="/customer/help"
        />
      </div>
    </div>
  )
}
