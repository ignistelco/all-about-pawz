'use client'

// Advertising — manage (§15.3): the working console for EXISTING
// campaigns. Lists the seller's campaigns from
// /api/seller/advertising/campaigns with budget/spend and the status
// actions (activate / pause / end via PATCH, delete for drafts).
// Creation lives on Campaigns (§15.7); this surface manages what's
// already on record. Capability-off mirrors the business page's
// honest empty state.

import Link from "next/link"
import { Megaphone } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoadError, SellerLoading, fmtCents, useSellerApi } from "@/components/pawz/seller/SellerData"
import { CampaignTable, type CampaignsData } from "../_components/AdvertisingShared"

export default function AdvertisingManagePage() {
  const { data, loading, error, reload } = useSellerApi<CampaignsData>("/api/seller/advertising/campaigns")

  const campaigns = data?.campaigns ?? []
  const totalBudget = campaigns.reduce((s, c) => s + (Number(c.budget_cents) || 0), 0)
  const totalSpent = campaigns.reduce((s, c) => s + (Number(c.spent_cents) || 0), 0)

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Manage Campaigns"
        description="Your existing campaigns — status, budget, and spend on your real record."
        actionLabel="Create campaign"
        actionHref="/seller/advertising/campaigns"
      />
      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : !data.canAdvertise ? (
        <SellerEmptyState
          icon={Megaphone}
          title="Advertising isn't enabled for your account yet"
          description="Advertising is a granted capability. When the platform enables it for your seller account, this section opens with your campaigns, sponsored placement, and rewards. Nothing is missing — the grant simply hasn't been made yet."
          actionLabel="Go to Business to enroll"
          actionHref="/seller/advertising/business"
        />
      ) : campaigns.length === 0 ? (
        <SellerEmptyState
          icon={Megaphone}
          title="No campaigns to manage yet"
          description="You haven't created a campaign yet. Create one — name, type, budget, and dates — and it will appear here with its status actions."
          actionLabel="Create campaign"
          actionHref="/seller/advertising/campaigns"
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border bg-card p-5">
              <p className="text-sm text-muted-foreground">Campaigns</p>
              <p className="mt-1 font-semibold">{campaigns.length}</p>
            </div>
            <div className="rounded-xl border bg-card p-5">
              <p className="text-sm text-muted-foreground">Total budget</p>
              <p className="mt-1 font-semibold">{fmtCents(totalBudget)}</p>
            </div>
            <div className="rounded-xl border bg-card p-5">
              <p className="text-sm text-muted-foreground">Recorded spend</p>
              <p className="mt-1 font-semibold">{fmtCents(totalSpent)}</p>
            </div>
          </div>
          <CampaignTable campaigns={campaigns} onChanged={reload} />
          <p className="text-sm text-muted-foreground">
            Need a new campaign? <Link href="/seller/advertising/campaigns" className="font-medium underline">Create one on Campaigns</Link>.
            Something not running? See <Link href="/seller/advertising/troubleshooting" className="font-medium underline">Troubleshooting</Link>.
          </p>
        </>
      )}
    </div>
  )
}
