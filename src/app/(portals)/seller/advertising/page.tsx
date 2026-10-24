'use client'

// Advertising — overview (§15.1): the section landing. Standing comes
// from seller_capabilities, the enrollment request from
// seller_advertising_enrollments, campaign counts/budget from the
// seller's real campaigns store, and rewards from seller_sales_rewards
// — all via GET /api/seller/advertising. No impressions/CTR are shown:
// no source records them, so none are invented.

import Link from "next/link"
import { Megaphone } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoadError, SellerLoading, field, fmtCents, fmtDate, useSellerApi } from "@/components/pawz/seller/SellerData"
import type { AdvertisingData } from "./_components/AdvertisingShared"

const LINKS = [
  { href: "/ads", title: "Ad Center", desc: "The marketplace Ad Center — tiered campaigns, creatives, billing, and delivery reporting on your advertiser account." },
  { href: "/seller/advertising/business", title: "Business", desc: "Your advertising standing and enrollment in Pawz Shop Business." },
  { href: "/seller/advertising/campaigns", title: "Campaigns", desc: "Create a campaign — name, type, budget, listing, and dates." },
  { href: "/seller/advertising/manage", title: "Manage campaigns", desc: "Activate, pause, end, or delete your existing campaigns." },
  { href: "/seller/advertising/sem", title: "Sponsored placement (SEM)", desc: "Sponsored placement measurements and SEM campaigns." },
  { href: "/seller/advertising/rewards", title: "Sales rewards", desc: "Rewards issued to your seller record, with amount and status." },
  { href: "/seller/advertising/connect", title: "Connect", desc: "How your account connects to marketplace advertising." },
  { href: "/seller/advertising/troubleshooting", title: "Troubleshooting", desc: "Campaign not running, placement, budget, and rewards help." },
]

export default function AdvertisingOverviewPage() {
  const { data, loading, error } = useSellerApi<AdvertisingData>("/api/seller/advertising")

  const campaigns = data?.campaigns ?? []
  const byStatus = (s: string) => campaigns.filter((c) => c.status === s).length
  const totalBudget = campaigns.reduce((sum, c) => sum + (Number(c.budget_cents) || 0), 0)
  const latestReward = data?.rewards?.[0]

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Advertising"
        description="Promote your products across the marketplace — sponsored placement, campaigns, and rewards, from your real record."
      />
      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : (
        <>
          {!data.canAdvertise && !data.enrollment && (
            <SellerEmptyState
              icon={Megaphone}
              title="Advertising isn't enabled for your account yet"
              description="Advertising is a granted capability. When the platform enables it for your seller account, this section opens with your campaigns, sponsored placement, and rewards. Nothing is missing — the grant simply hasn't been made yet. You can request it from the Business page."
              actionLabel="Go to Business to enroll"
              actionHref="/seller/advertising/business"
            />
          )}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border bg-card p-5">
              <p className="text-sm text-muted-foreground">Capability standing</p>
              <p className="mt-1 font-semibold">{data.canAdvertise ? "Advertising granted" : "Not granted yet"}</p>
              {data.enrollment && !data.canAdvertise && (
                <p className="mt-1 text-sm text-muted-foreground">
                  Enrollment {field(data.enrollment, "status")} — requested {fmtDate(data.enrollment.created_at)}
                </p>
              )}
            </div>
            <div className="rounded-xl border bg-card p-5">
              <p className="text-sm text-muted-foreground">Campaigns</p>
              <p className="mt-1 font-semibold">{campaigns.length} total</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {byStatus("active")} active · {byStatus("draft")} draft · {byStatus("paused")} paused · {byStatus("ended")} ended
              </p>
            </div>
            <div className="rounded-xl border bg-card p-5">
              <p className="text-sm text-muted-foreground">Total campaign budget</p>
              <p className="mt-1 font-semibold">{campaigns.length ? fmtCents(totalBudget) : "—"}</p>
              <p className="mt-1 text-sm text-muted-foreground">Across all your campaigns on record.</p>
            </div>
            <div className="rounded-xl border bg-card p-5">
              <p className="text-sm text-muted-foreground">Sales rewards</p>
              <p className="mt-1 font-semibold">{data.rewards.length} issued</p>
              {latestReward ? (
                <p className="mt-1 text-sm text-muted-foreground">
                  Latest: {fmtCents(latestReward.amount_cents)} · {field(latestReward, "status")} · {fmtDate(latestReward.created_at)}
                </p>
              ) : (
                <p className="mt-1 text-sm text-muted-foreground">No rewards on your record yet.</p>
              )}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {LINKS.map((l) => (
              <Link key={l.href} href={l.href} className="rounded-xl border bg-card p-5 transition-colors hover:bg-muted/40">
                <span className="font-semibold">{l.title}</span>
                <span className="mt-1 block text-sm text-muted-foreground">{l.desc}</span>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
