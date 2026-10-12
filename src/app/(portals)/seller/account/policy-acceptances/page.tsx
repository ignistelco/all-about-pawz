'use client'

import { FileCheck2 } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"

// policy_versions / policy_evaluations tables do not exist yet — empty state only.
export default function PolicyAcceptancesPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <SellerPageHeader
        title="Policy Acceptances"
        description="The marketplace policies you've acknowledged, with acceptance dates."
      />
      <div className="rounded-xl border bg-card p-6">
        <SellerEmptyState
          icon={FileCheck2}
          title="No acceptances on record"
          description="Accepted policies and their dates will be listed here once policy tracking is wired up. New policies that need your acceptance will appear in Governance → Policies."
        />
      </div>
    </div>
  )
}
