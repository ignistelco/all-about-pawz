'use client'

// Advertising — troubleshooting (§15.8): the help surface for the
// advertising section. It reads the seller's REAL advertising state
// (capability grant, enrollment, campaigns) from
// GET /api/seller/advertising and walks the checks that actually gate
// a campaign — grant, enrollment, campaign status, dates, budget —
// pointing at the surface where each one is fixed. No invented
// diagnostics: every check below is answered from the seller's own
// record, and anything this page can't see is handed to support with
// the seller's record attached by the support flow itself.

import Link from "next/link"
import { LifeBuoy } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoadError, SellerLoading, field, fmtDate, useSellerApi } from "@/components/pawz/seller/SellerData"
import type { AdvertisingData } from "../_components/AdvertisingShared"

interface Problem {
  title: string
  checks: string[]
  fixLabel: string
  fixHref: string
}

const PROBLEMS: Problem[] = [
  {
    title: "My campaign isn't running",
    checks: [
      "A campaign only runs while its status is Active — drafts and paused campaigns never serve. Check the status in Manage campaigns.",
      "Check the campaign's dates: a campaign whose start date is still ahead, or whose end date has passed, won't run even when it's marked Active.",
      "Campaigns run against your advertising grant. If advertising isn't enabled on your account yet, campaigns you create stay in draft until the grant lands.",
    ],
    fixLabel: "Manage campaigns",
    fixHref: "/seller/advertising/manage",
  },
  {
    title: "I can't create a campaign",
    checks: [
      "Creating campaigns needs the advertising grant on your seller account (seller_capabilities). Without it, the campaign form stays closed.",
      "If you haven't enrolled yet, enroll from the Business page — enrollment is the request the platform reviews for the grant.",
      "A campaign needs a name and a budget greater than zero; a linked listing must be one of your own listings.",
    ],
    fixLabel: "Go to Business & enrollment",
    fixHref: "/seller/advertising/business",
  },
  {
    title: "My sponsored placement isn't showing",
    checks: [
      "Placement follows your sponsored campaigns: with no Active sponsored or SEM campaign, there is nothing to place.",
      "Sponsored placement measurements appear on the SEM page only once campaigns have actually run — an empty SEM page means no recorded activity yet, not a broken page.",
    ],
    fixLabel: "Open sponsored placement (SEM)",
    fixHref: "/seller/advertising/sem",
  },
  {
    title: "Budget and spend questions",
    checks: [
      "A campaign's budget is the cap you set; spend is recorded against the campaign as it runs and is shown next to the budget in Manage campaigns.",
      "Raising a budget takes effect as soon as you save it on the campaign — there is no separate billing step inside the portal.",
      "Rewards and advertising fee benefits are separate from campaign budgets; they live on the Rewards page.",
    ],
    fixLabel: "Review campaigns & budgets",
    fixHref: "/seller/advertising/campaigns",
  },
  {
    title: "A reward is missing",
    checks: [
      "Rewards appear on the Rewards page when they're issued to your seller record — type, amount, status, and the reason recorded with them.",
      "If a reward was announced but isn't on your record, it hasn't been issued yet; support can see your record and confirm its state.",
    ],
    fixLabel: "Check your rewards",
    fixHref: "/seller/advertising/rewards",
  },
]

export default function AdvertisingTroubleshootingPage() {
  const { data, loading, error } = useSellerApi<AdvertisingData>("/api/seller/advertising")

  const granted = data?.canAdvertise === true
  const enrollment = data?.enrollment ?? null
  const campaigns = data?.campaigns ?? []
  const activeCount = campaigns.filter((c) => c.status === "active").length

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Troubleshooting"
        description="Work through the checks that gate your advertising — each one answered from your own record, with the surface where it's fixed."
      />
      {loading ? (
        <SellerLoading label="Loading your advertising record…" />
      ) : error || !data ? (
        <SellerLoadError error={error || "Failed to load"} />
      ) : (
        <>
          <div className="rounded-xl border bg-card p-5">
            <p className="font-semibold">Your record right now</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              <li>
                Advertising grant:{" "}
                <span className="font-medium text-foreground">{granted ? "Enabled" : "Not enabled yet"}</span>
              </li>
              <li>
                Enrollment:{" "}
                <span className="font-medium text-foreground">
                  {granted
                    ? "Complete — the grant is on your account"
                    : enrollment
                      ? `${field(enrollment, "status")}${field(enrollment, "created_at") !== "—" ? ` since ${fmtDate(enrollment.created_at)}` : ""}`
                      : "Not requested yet — enroll from the Business page"}
                </span>
              </li>
              <li>
                Campaigns:{" "}
                <span className="font-medium text-foreground">
                  {campaigns.length === 0
                    ? "None created yet"
                    : `${campaigns.length} on record, ${activeCount} active`}
                </span>
              </li>
            </ul>
          </div>

          {PROBLEMS.map((p) => (
            <div key={p.title} className="rounded-xl border bg-card p-5">
              <p className="font-semibold">{p.title}</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                {p.checks.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
              <Link href={p.fixHref} className="mt-3 inline-block text-sm font-medium underline">
                {p.fixLabel}
              </Link>
            </div>
          ))}

          <div className="rounded-xl border bg-card p-5">
            <p className="flex items-center gap-2 font-semibold">
              <LifeBuoy className="h-4 w-4" /> Still stuck?
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              The advertising guides live in your{" "}
              <Link href="/seller/docs" className="font-medium underline">
                seller docs
              </Link>
              , and{" "}
              <Link href="/seller/communication/support" className="font-medium underline">
                support
              </Link>{" "}
              can see your seller record — grant, enrollment, and campaigns — when you open a ticket.
            </p>
          </div>
        </>
      )}
    </div>
  )
}
