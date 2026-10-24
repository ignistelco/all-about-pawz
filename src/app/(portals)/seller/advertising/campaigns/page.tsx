'use client'

// Advertising — campaigns (§15.7): create a campaign and see the full
// list. The create form (name, type, budget $, optional governed
// listing from /api/seller/catalog, dates) POSTs to
// /api/seller/advertising/campaigns, which enforces the can_advertise
// grant server-side. New campaigns start as drafts; activation and
// other status actions live on Manage (§15.3) and in the list below.

import Link from "next/link"
import { Megaphone } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoadError, SellerLoading, useSellerApi } from "@/components/pawz/seller/SellerData"
import { CampaignCreateForm, CampaignTable, type CampaignsData } from "../_components/AdvertisingShared"

export default function AdvertisingCampaignsPage() {
  const { data, loading, error, reload } = useSellerApi<CampaignsData>("/api/seller/advertising/campaigns")

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Campaigns"
        description="Create campaigns and see every campaign on your record."
      />
      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : !data.canAdvertise ? (
        <SellerEmptyState
          icon={Megaphone}
          title="Advertising isn't active for your account yet"
          description="Advertising opens the moment your advertiser account exists, and activation is self-serve: one account per user in the Ad Center, created in a minute — no enrollment review, no approval queue, no one to contact."
          actionLabel="Activate in the Ad Center"
          actionHref="/ads/onboarding"
        />
      ) : (
        <>
          <CampaignCreateForm onCreated={reload} />
          <section className="space-y-3">
            <h3 className="font-semibold">Your campaigns ({data.campaigns.length})</h3>
            <CampaignTable campaigns={data.campaigns} onChanged={reload} />
          </section>
          <p className="text-sm text-muted-foreground">
            The dedicated management console is <Link href="/seller/advertising/manage" className="font-medium underline">Manage campaigns</Link>.
          </p>
        </>
      )}
    </div>
  )
}
