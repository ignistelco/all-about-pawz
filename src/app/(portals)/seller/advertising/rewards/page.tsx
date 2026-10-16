'use client'

// Advertising — sales rewards (§15.6): the seller's rewards record
// from seller_sales_rewards (migration 20261104) via
// GET /api/seller/advertising — type, amount, status, reason, and
// date per reward, with an honest empty state. The published
// fee-schedule advertising benefits stay as a clearly-labelled
// secondary section: they are real fee rows from /api/seller/payments,
// not rewards, and are no longer presented as the rewards record.
// The old promotions-count leg is dropped — a tenant-wide promotions
// count was never a seller reward.

import { useState } from "react"
import Link from "next/link"
import { Check, Copy, Gift, Link2 } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading, SellerTable, field, fmtCents, fmtDate, sellerPost, useSellerApi,
} from "@/components/pawz/seller/SellerData"
import type { AdvertisingData } from "../_components/AdvertisingShared"

type PaymentsData = { fees: Record<string, unknown>[] }

// Referral link (quick action N.6) — generates the seller's referral
// link from POST /api/seller/advertising { action: "referral_link" }:
// their real public storefront URL with referral attribution. The
// generation is audit-logged server-side; the link is shown here with
// a copy control. No slug on the record → the API's honest 409 shows.
function ReferralLinkPanel() {
  const [link, setLink] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  async function generate() {
    setBusy(true)
    setError(null)
    try {
      const d = (await sellerPost("/api/seller/advertising", { action: "referral_link" })) as { referralLink?: string }
      if (!d.referralLink) throw new Error("No referral link was returned")
      setLink(d.referralLink)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to generate referral link")
    } finally {
      setBusy(false)
    }
  }

  async function copy() {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <section className="space-y-3 rounded-xl border bg-card p-5">
      <h3 className="flex items-center gap-2 font-semibold"><Link2 className="h-4 w-4" /> Referral link</h3>
      <p className="text-sm text-muted-foreground">
        Share your referral link anywhere — it opens your public storefront with referral
        attribution attached, so visits and sales that start from it carry your store&apos;s
        referral stamp.
      </p>
      {error && <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
      {link ? (
        <div className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 break-all rounded bg-muted px-3 py-2 text-xs">{link}</code>
          <button type="button" onClick={copy} className="inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-sm font-medium hover:bg-muted">
            {copied ? <Check className="h-4 w-4 text-green-700" /> : <Copy className="h-4 w-4" />}
            {copied ? "Copied" : "Copy link"}
          </button>
          <button type="button" disabled={busy} onClick={generate} className="rounded-md border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50">
            Regenerate
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={generate}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {busy ? "Generating…" : "Generate referral link"}
        </button>
      )}
    </section>
  )
}

export default function AdvertisingRewardsPage() {
  const adv = useSellerApi<AdvertisingData>("/api/seller/advertising")
  const payments = useSellerApi<PaymentsData>("/api/seller/payments")

  const rewards = adv.data?.rewards ?? []
  const adFees = (payments.data?.fees ?? []).filter((f) =>
    `${field(f, "fee_type")} ${field(f, "category_name")}`.toLowerCase().includes("advert")
  )

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Sales Rewards"
        description="Rewards issued to your seller record — type, amount, status, and why each was issued."
      />
      {adv.loading ? (
        <SellerLoading />
      ) : adv.error || !adv.data ? (
        <div className="rounded-xl border bg-card p-5">
          <p className="font-semibold">Rewards record unavailable</p>
          <p className="mt-1 text-sm text-muted-foreground">{adv.error || "Rewards couldn't be loaded."}</p>
        </div>
      ) : rewards.length === 0 ? (
        <SellerEmptyState
          icon={Gift}
          title="No rewards on your record yet"
          description="When a sales reward is issued to your account, it lands here with its type, amount, status, and the reason it was issued. Nothing has been issued yet."
        />
      ) : (
        <section className="space-y-3">
          <h3 className="font-semibold">Your rewards ({rewards.length})</h3>
          <SellerTable
            columns={[
              { key: "reward_type", label: "Type", render: (r) => (field(r, "reward_type") || "—").replace(/_/g, " ") },
              { key: "amount", label: "Amount", render: (r) => fmtCents(r.amount_cents) },
              { key: "status", label: "Status", render: (r) => field(r, "status") },
              { key: "reason", label: "Reason", render: (r) => field(r, "reason") },
              { key: "created_at", label: "Issued", render: (r) => fmtDate(r.created_at) },
            ]}
            rows={rewards}
            empty="No rewards on your record yet."
          />
        </section>
      )}

      {!payments.loading && !payments.error && adFees.length > 0 && (
        <section className="space-y-3">
          <h3 className="font-semibold">Advertising fee benefits (published fee schedule)</h3>
          <p className="text-sm text-muted-foreground">
            These are published fee-schedule entries that touch advertising — benefits on the schedule,
            separate from rewards issued to your record above.
          </p>
          <SellerTable
            columns={[
              { key: "category_name", label: "Category", render: (r) => field(r, "category_name") || "All categories" },
              { key: "fee_type", label: "Type", render: (r) => (field(r, "fee_type") || "—").replace(/_/g, " ") },
              {
                key: "rate",
                label: "Rate",
                render: (r) => `${(Number(r.rate ?? 0) * 100).toFixed(2)}%${Number(r.flat_amount ?? 0) > 0 ? ` + $${Number(r.flat_amount).toFixed(2)}` : ""}`,
              },
            ]}
            rows={adFees}
            empty="No advertising-specific fee benefits are published for your marketplace."
          />
        </section>
      )}
      <ReferralLinkPanel />
      <p className="text-sm text-muted-foreground">
        A reward you expected isn&apos;t here? See{" "}
        <Link href="/seller/advertising/troubleshooting" className="font-medium underline">Troubleshooting</Link>.
      </p>
    </div>
  )
}
