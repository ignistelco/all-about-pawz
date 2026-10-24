'use client'

// Advertising — connect: the connection state between this seller
// account and the advertising platform. There is no third-party ad
// account to link — advertising runs on the platform's own record,
// gated by the can_advertise capability — so "connected" is the
// grant itself, read live from /api/seller/shell.

import Link from "next/link"
import { Plug } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoadError, SellerLoading, useSellerApi } from "@/components/pawz/seller/SellerData"

type ShellData = { capabilities: { can_advertise: boolean } | null }

export default function AdvertisingConnectPage() {
  const { data, loading, error } = useSellerApi<ShellData>("/api/seller/shell")

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Connect"
        description="How your account connects to marketplace advertising."
      />
      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : data.capabilities?.can_advertise ? (
        <div className="max-w-xl rounded-xl border bg-card p-6">
          <span className="flex items-center gap-2">
            <Plug className="h-5 w-5 text-emerald-600" />
            <h3 className="font-semibold">Connected</h3>
          </span>
          <p className="mt-2 text-sm text-muted-foreground">
            Your seller account is connected to marketplace advertising — no external ad account or
            third-party login is involved. Campaigns, sponsored placement, and rewards all run on your
            seller record.
          </p>
          <p className="mt-3 text-sm">
            <Link href="/ads" className="font-medium underline">Open the Ad Center</Link>
          </p>
        </div>
      ) : (
        <SellerEmptyState
          icon={Plug}
          title="Not connected yet"
          description="Connection is your advertiser account, and it's self-serve: activate in the Ad Center and this page confirms the connection — the advertising surfaces open immediately. No request, no approval queue, no separate account to link."
          actionLabel="Activate in the Ad Center"
          actionHref="/ads/onboarding"
        />
      )}
    </div>
  )
}
