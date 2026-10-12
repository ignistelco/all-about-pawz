'use client'

import { Trophy } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"

export default function BuyBoxPage() {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border bg-card p-5">
          <p className="text-sm text-muted-foreground">Buy box win rate</p>
          <p className="mt-2 text-3xl font-bold">—</p>
        </div>
        <div className="rounded-xl border bg-card p-5">
          <p className="text-sm text-muted-foreground">Eligible listings</p>
          <p className="mt-2 text-3xl font-bold">0</p>
        </div>
        <div className="rounded-xl border bg-card p-5">
          <p className="text-sm text-muted-foreground">Listings winning buy box</p>
          <p className="mt-2 text-3xl font-bold">0</p>
        </div>
      </div>
      <div className="rounded-xl border bg-card p-6">
        <SellerEmptyState
          icon={Trophy}
          title="No eligible listings"
          description="Listings eligible to win the buy box will appear here once your catalog is live."
        />
      </div>
    </div>
  )
}
