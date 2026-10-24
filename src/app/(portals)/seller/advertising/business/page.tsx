'use client'

// Advertising — business (§15.2): the seller's advertising standing.
// Access is the advertising unlock — the seller_capabilities flag OR
// an active advertiser account (K1), read live from /api/seller/shell.
// Advertising is SELF-SERVE (the owner's ruling): there is no
// enrollment review and no grant decision to wait for. A seller
// without the unlock activates in the Ad Center (/ads/onboarding);
// a legacy enrollment row, when one exists, is shown as a record —
// it is not a gate and never was the path in.

import Link from "next/link"
import { Megaphone } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoadError, SellerLoading, field, fmtDate, useSellerApi } from "@/components/pawz/seller/SellerData"
import type { AdvertisingData } from "../_components/AdvertisingShared"

type ShellData = {
  seller: Record<string, unknown> | null
  capabilities: { can_advertise: boolean; is_pro: boolean } | null
}

function EnrollmentPanel() {
  const adv = useSellerApi<AdvertisingData>("/api/seller/advertising")

  if (adv.loading) return <SellerLoading />
  if (adv.error || !adv.data) {
    return (
      <div className="rounded-xl border bg-card p-5">
        <p className="font-semibold">Activation</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {adv.error || "Your advertising standing couldn't be loaded."}
        </p>
        <Link href="/ads/onboarding" className="mt-3 inline-block text-sm font-medium underline">Activate in the Ad Center</Link>
      </div>
    )
  }
  if (adv.data.canAdvertise) {
    return (
      <div className="rounded-xl border bg-card p-5">
        <p className="font-semibold">Advertising is active</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Your advertiser account is the unlock — campaigns, sponsored placement, and rewards are open.
        </p>
        <Link href="/ads" className="mt-3 inline-block text-sm font-medium underline">Open the Ad Center</Link>
      </div>
    )
  }
  const enrollment = adv.data.enrollment
  return (
    <div className="rounded-xl border bg-card p-5">
      <p className="font-semibold">Activate advertising</p>
      <p className="mt-1 text-sm text-muted-foreground">
        Advertising is self-serve — your advertiser account is created in the Ad Center in about a
        minute, and this section opens the moment it exists. There is no enrollment review and no
        grant decision to wait for.
      </p>
      {enrollment && (
        <p className="mt-2 text-sm text-muted-foreground">
          An enrollment from {fmtDate(enrollment.created_at)} (status: {field(enrollment, "status")}) is on
          file — it&apos;s a record, not a gate.
        </p>
      )}
      <Link
        href="/ads/onboarding"
        className="mt-4 inline-block rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
      >
        Activate in the Ad Center
      </Link>
    </div>
  )
}

export default function AdvertisingBusinessPage() {
  const { data, loading, error } = useSellerApi<ShellData>("/api/seller/shell")

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Advertising — Business"
        description="Promote your products across the marketplace — sponsored placement, deals, and campaigns."
      />
      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : !data.capabilities?.can_advertise ? (
        <div className="space-y-6">
          <SellerEmptyState
            icon={Megaphone}
            title="Advertising isn't active for your account yet"
            description="Advertising opens the moment your advertiser account exists, and activation is self-serve: one account per user in the Ad Center, created in a minute — no enrollment review, no approval queue, no one to contact."
            actionLabel="Activate in the Ad Center"
            actionHref="/ads/onboarding"
          />
          <EnrollmentPanel />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border bg-card p-5">
            <p className="font-semibold">Advertising is enabled</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Your account{data.capabilities.is_pro ? " (Pro)" : ""} can run sponsored placements and join
              promotional campaigns.
            </p>
          </div>
          <Link href="/seller/advertising" className="rounded-xl border bg-card p-5 transition-colors hover:bg-muted/40">
            <span className="font-semibold">Advertising overview</span>
            <span className="mt-1 block text-sm text-muted-foreground">Standing, campaign counts, budget, and rewards at a glance.</span>
          </Link>
          <Link href="/seller/advertising/campaigns" className="rounded-xl border bg-card p-5 transition-colors hover:bg-muted/40">
            <span className="font-semibold">Campaigns</span>
            <span className="mt-1 block text-sm text-muted-foreground">Create a campaign with a budget, listing, and dates.</span>
          </Link>
          <Link href="/seller/advertising/manage" className="rounded-xl border bg-card p-5 transition-colors hover:bg-muted/40">
            <span className="font-semibold">Manage campaigns</span>
            <span className="mt-1 block text-sm text-muted-foreground">Activate, pause, end, or delete your existing campaigns.</span>
          </Link>
          <Link href="/seller/advertising/sem" className="rounded-xl border bg-card p-5 transition-colors hover:bg-muted/40">
            <span className="font-semibold">Sponsored placement (SEM)</span>
            <span className="mt-1 block text-sm text-muted-foreground">Promote products in search results and on product pages.</span>
          </Link>
          <Link href="/seller/promotions/flash-deals" className="rounded-xl border bg-card p-5 transition-colors hover:bg-muted/40">
            <span className="font-semibold">Flash deals</span>
            <span className="mt-1 block text-sm text-muted-foreground">Time-limited campaigns with featured placement.</span>
          </Link>
          <Link href="/seller/advertising/rewards" className="rounded-xl border bg-card p-5 transition-colors hover:bg-muted/40">
            <span className="font-semibold">Rewards</span>
            <span className="mt-1 block text-sm text-muted-foreground">Advertising credits and fee benefits on your record.</span>
          </Link>
          <Link href="/seller/advertising/troubleshooting" className="rounded-xl border bg-card p-5 transition-colors hover:bg-muted/40">
            <span className="font-semibold">Troubleshooting</span>
            <span className="mt-1 block text-sm text-muted-foreground">Campaign not running, placement, budget, and rewards help.</span>
          </Link>
        </div>
      )}
    </div>
  )
}
