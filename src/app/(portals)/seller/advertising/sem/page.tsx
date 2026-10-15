'use client'

// Advertising — SEM (sponsored placement): the sponsored-placement
// playbook surface. Standing comes from the seller capability and
// any recorded sponsored/search measurements; campaign activity
// lives in promotions and search insights.

import { FactsView } from "../../analytics/_components/FactsView"
import { useSellerApi } from "@/components/pawz/seller/SellerData"

type ShellData = { capabilities: { can_advertise: boolean } | null }

function CapabilityNote() {
  const { data } = useSellerApi<ShellData>("/api/seller/shell")
  if (!data) return null
  return (
    <div className="rounded-xl border bg-card p-5">
      <p className="text-sm text-muted-foreground">Sponsored placement capability</p>
      <p className="mt-1 font-semibold">
        {data.capabilities?.can_advertise ? "Granted" : "Not granted yet"}
      </p>
      {!data.capabilities?.can_advertise && (
        <p className="mt-1 text-sm text-muted-foreground">
          Placement opens when the platform grants advertising on your account.
        </p>
      )}
    </div>
  )
}

export default function SemPage() {
  return (
    <FactsView
      title="Sponsored Placement (SEM)"
      description="Promote your products in search results and on product pages."
      needles={["sem", "sponsored", "placement", "ad_spend", "impression"]}
      emptyTitle="No sponsored-placement activity yet"
      emptyDescription="When sponsored campaigns run for your products, their impressions, spend, and search measurements will appear here."
    >
      <CapabilityNote />
    </FactsView>
  )
}
