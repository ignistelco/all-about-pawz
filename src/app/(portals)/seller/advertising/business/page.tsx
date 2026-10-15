'use client'

// Advertising — business: the seller's advertising standing. Access
// is a granted capability (seller_capabilities.can_advertise); this
// surface reads the live grant from /api/seller/shell and points at
// the working surfaces advertising feeds (promotions + sponsored
// placement).

import Link from "next/link"
import { Megaphone } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoadError, SellerLoading, field, useSellerApi } from "@/components/pawz/seller/SellerData"

type ShellData = {
  seller: Record<string, unknown> | null
  capabilities: { can_advertise: boolean; is_pro: boolean } | null
}

export default function AdvertisingBusinessPage() {
  const { data, loading, error } = useSellerApi<ShellData>("/api/seller/shell")

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Advertising"
        description="Promote your products across the marketplace — sponsored placement, deals, and campaigns."
      />
      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : !data.capabilities?.can_advertise ? (
        <SellerEmptyState
          icon={Megaphone}
          title="Advertising isn't enabled for your account yet"
          description="Advertising is a granted capability. When the platform enables it for your seller account, this section opens with your campaigns, sponsored placement, and rewards. Nothing is missing — the grant simply hasn't been made yet."
          actionLabel="Ask about advertising"
          actionHref="/seller/communication/support"
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border bg-card p-5">
            <p className="font-semibold">Advertising is enabled</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Your account{data.capabilities.is_pro ? " (Pro)" : ""} can run sponsored placements and join
              promotional campaigns.
            </p>
          </div>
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
        </div>
      )}
    </div>
  )
}
