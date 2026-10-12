'use client'

import { ScrollText } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"

// policies / policy_versions tables do not exist yet — read-only empty state.
export default function PoliciesPage() {
  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Policies"
        description="Marketplace policies that apply to your seller account. Sellers can read policies here; they are managed by All About Pawz."
      />
      <div className="rounded-xl border bg-card p-6">
        <SellerEmptyState
          icon={ScrollText}
          title="No policies published yet"
          description="Published marketplace policies will be listed here for your review. Policies that require your acceptance will show an action button."
        />
      </div>
    </div>
  )
}
