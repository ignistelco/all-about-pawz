'use client'

// Advertising — business (§15.2): the seller's advertising standing
// and the enrollment action. Access is a granted capability
// (seller_capabilities.can_advertise), read live from /api/seller/shell.
// When the grant hasn't been made, the seller can ENROLL — POST
// {action:"enroll"} to /api/seller/advertising creates their
// seller_advertising_enrollments row (the request for the grant);
// a pending enrollment shows its status and request date here.

import { useState } from "react"
import Link from "next/link"
import { Megaphone } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoadError, SellerLoading, field, fmtDate, sellerPost, useSellerApi } from "@/components/pawz/seller/SellerData"
import type { AdvertisingData } from "../_components/AdvertisingShared"

type ShellData = {
  seller: Record<string, unknown> | null
  capabilities: { can_advertise: boolean; is_pro: boolean } | null
}

function EnrollmentPanel() {
  const adv = useSellerApi<AdvertisingData>("/api/seller/advertising")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function enroll() {
    setBusy(true)
    setError(null)
    try {
      await sellerPost("/api/seller/advertising", { action: "enroll" })
      adv.reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Enrollment failed")
    } finally {
      setBusy(false)
    }
  }

  if (adv.loading) return <SellerLoading />
  if (adv.error || !adv.data) {
    return (
      <div className="rounded-xl border bg-card p-5">
        <p className="font-semibold">Enrollment</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {adv.error || "Enrollment status couldn't be loaded."} You can still ask about advertising through support.
        </p>
        <Link href="/seller/communication/support" className="mt-3 inline-block text-sm font-medium underline">Ask about advertising</Link>
      </div>
    )
  }
  const enrollment = adv.data.enrollment
  if (!enrollment) {
    return (
      <div className="rounded-xl border bg-card p-5">
        <p className="font-semibold">Enroll in Pawz Shop Business</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Enrollment is your request for the advertising grant. The platform reviews enrollment requests;
          when the grant is made, campaigns, sponsored placement, and rewards open on your account.
        </p>
        {error && <p className="mt-3 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
        <button
          type="button"
          disabled={busy}
          onClick={enroll}
          className="mt-4 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {busy ? "Enrolling…" : "Enroll in Pawz Shop Business"}
        </button>
      </div>
    )
  }
  const status = field(enrollment, "status")
  return (
    <div className="rounded-xl border bg-card p-5">
      <p className="font-semibold">Enrollment {status}</p>
      <p className="mt-1 text-sm text-muted-foreground">
        {status === "pending"
          ? `Your enrollment request was received on ${fmtDate(enrollment.created_at)} and is awaiting the platform's grant decision. This page updates when the decision is made.`
          : status === "approved"
            ? `Your enrollment was approved on ${fmtDate(enrollment.updated_at ?? enrollment.created_at)}.`
            : `Your enrollment was declined on ${fmtDate(enrollment.updated_at ?? enrollment.created_at)}. Contact support if you'd like the decision reviewed.`}
      </p>
      <Link href="/seller/communication/support" className="mt-3 inline-block text-sm font-medium underline">Ask about advertising</Link>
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
            title="Advertising isn't enabled for your account yet"
            description="Advertising is a granted capability. When the platform enables it for your seller account, this section opens with your campaigns, sponsored placement, and rewards. Nothing is missing — the grant simply hasn't been made yet."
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
