'use client'

// Advertising — SEM (sponsored placement): the sponsored-placement
// playbook surface. Standing comes from the seller capability and
// any recorded sponsored/search measurements (FactsView over
// seller_metric_facts, kept below); the campaign leg lists the
// seller's sem/sponsored campaigns from the campaigns store and,
// when the capability is granted, offers creation preset to sem.
// The destinations leg (§15.5, recovered by the 2026-10-23 branch
// audit from ship/seller-h ab0c1ed2): each campaign's ad destinations
// are stored records over seller_ad_destinations (applied live
// 2026-10-23) that the seller can export as CSV. There is no
// third-party ads-platform integration — no fake sync, no invented
// impressions or spend.

import Link from "next/link"
import { FactsView } from "../../analytics/_components/FactsView"
import { SellerLoading, useSellerApi } from "@/components/pawz/seller/SellerData"
import { CampaignCreateForm, CampaignTable, type CampaignsData } from "../_components/AdvertisingShared"
import AdDestinations from "../_components/AdDestinations"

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
          Placement opens when the platform grants advertising on your account.{" "}
          <Link href="/seller/advertising/business" className="font-medium underline">Enroll from the Business page</Link>.
        </p>
      )}
    </div>
  )
}

function SemCampaigns() {
  const { data, loading, error, reload } = useSellerApi<CampaignsData>("/api/seller/advertising/campaigns")
  if (loading) return <SellerLoading />
  if (error || !data) {
    return (
      <div className="rounded-xl border bg-card p-5">
        <p className="font-semibold">SEM campaigns</p>
        <p className="mt-1 text-sm text-muted-foreground">{error || "Campaigns couldn't be loaded."}</p>
      </div>
    )
  }
  const semCampaigns = data.campaigns.filter((c) => c.campaign_type === "sem" || c.campaign_type === "sponsored")
  return (
    <section className="space-y-4">
      <div>
        <h3 className="font-semibold">SEM &amp; sponsored campaigns ({semCampaigns.length})</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Campaigns of type SEM or sponsored from your campaign record. Manage status on{" "}
          <Link href="/seller/advertising/manage" className="font-medium underline">Manage campaigns</Link>.
        </p>
      </div>
      <CampaignTable campaigns={semCampaigns} onChanged={reload} />
      {data.canAdvertise ? (
        <CampaignCreateForm presetType="sem" onCreated={reload} />
      ) : (
        <p className="text-sm text-muted-foreground">
          Creating SEM campaigns opens when the platform grants advertising on your account —{" "}
          <Link href="/seller/advertising/business" className="font-medium underline">enroll on the Business page</Link>.
        </p>
      )}
    </section>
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
      <SemCampaigns />
      <section className="space-y-3">
        <h3 className="font-semibold">Ad destinations</h3>
        <AdDestinations />
      </section>
    </FactsView>
  )
}
