'use client'

// Advertising — rewards: credits and benefits that touch advertising
// on the seller's real record: advertising-type fee entries on the
// published fee schedules, and the campaigns live on the promotions
// record.

import { Gift } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, SellerTable, field, useSellerApi,
} from "@/components/pawz/seller/SellerData"

type PaymentsData = { fees: Record<string, unknown>[] }
type PromoData = { promotions: Record<string, unknown>[] }

export default function AdvertisingRewardsPage() {
  const payments = useSellerApi<PaymentsData>("/api/seller/payments")
  const promos = useSellerApi<PromoData>("/api/seller/promotions")

  const adFees = (payments.data?.fees ?? []).filter((f) =>
    `${field(f, "fee_type")} ${field(f, "category_name")}`.toLowerCase().includes("advert")
  )

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Rewards"
        description="Advertising credits, fee benefits, and campaign rewards on your record."
      />
      {payments.loading || promos.loading ? (
        <SellerLoading />
      ) : payments.error ? (
        <SellerLoadError message={payments.error} />
      ) : adFees.length === 0 && (promos.data?.promotions.length ?? 0) === 0 ? (
        <SellerEmptyState
          icon={Gift}
          title="No rewards on your record yet"
          description="Advertising credits and promotional rewards land here when they're issued — as fee-schedule benefits and campaign entries you can point to."
        />
      ) : (
        <>
          <section className="space-y-3">
            <h3 className="font-semibold">Advertising fee benefits</h3>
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
          <section className="space-y-3">
            <h3 className="font-semibold">Campaigns available</h3>
            <p className="text-sm text-muted-foreground">
              {(promos.data?.promotions.length ?? 0)} campaign(s) on the promotions record — see Promotions
              for codes, values, and windows.
            </p>
          </section>
        </>
      )}
    </div>
  )
}
