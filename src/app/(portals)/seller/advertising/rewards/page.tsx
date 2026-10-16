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

import Link from "next/link"
import { Gift } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading, SellerTable, field, fmtCents, fmtDate, useSellerApi,
} from "@/components/pawz/seller/SellerData"
import type { AdvertisingData } from "../_components/AdvertisingShared"

type PaymentsData = { fees: Record<string, unknown>[] }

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
      <p className="text-sm text-muted-foreground">
        A reward you expected isn&apos;t here? See{" "}
        <Link href="/seller/advertising/troubleshooting" className="font-medium underline">Troubleshooting</Link>.
      </p>
    </div>
  )
}
