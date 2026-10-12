'use client'

import { ThumbsDown } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"

function StatCard({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-xl border bg-card p-5">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-2 text-3xl font-bold text-muted-foreground">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </div>
  )
}

export default function NegativeFeedbackPage() {
  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Negative Feedback"
        description="1–2 star ratings and critical buyer reviews."
      />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Negative feedback (90d)" value="—" hint="Count of 1–2 star ratings" />
        <StatCard label="Feedback rate" value="—" hint="Negative ÷ total rated orders" />
        <StatCard label="Avg. rating" value="—" hint="Average across all ratings" />
        <StatCard label="Trend" value="—" hint="Vs. previous 90 days" />
      </div>
      <div className="rounded-xl border bg-card p-6">
        <SellerEmptyState
          icon={ThumbsDown}
          title="No feedback data yet"
          description="Buyer ratings and reviews will appear here once feedback is collected on your orders."
        />
      </div>
    </div>
  )
}
