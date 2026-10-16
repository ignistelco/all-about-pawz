'use client'

// Fees — the tenant's published fee schedules (seller_fee_schedules,
// data-graph E2): the platform publishes them from the admin Fees
// console and sellers read the rates that apply to their categories
// here. Rates render from the rows — never from a hardcoded table.

import { Percent } from "lucide-react"
import { SellerPageHeader, SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  fmtDate,
  fmtDollars,
  field,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface PaymentsData {
  fees: Record<string, unknown>[]
}

function feeValue(f: Record<string, unknown>) {
  const rate = Number(f.rate)
  const flat = Number(f.flat_amount)
  const parts: string[] = []
  // seller_fee_schedules.rate is a PERCENT (the admin Fees console's form
  // labels it "Rate (%)" and renders it as-is; the accrual engine charges
  // rate/100 of the order total). Rendering rate × 100 — the previous
  // version — overstated every rate a hundredfold.
  if (Number.isFinite(rate) && rate > 0) parts.push(`${rate.toFixed(2).replace(/\.?0+$/, "")}%`)
  if (Number.isFinite(flat) && flat > 0) parts.push(fmtDollars(flat))
  return parts.length ? parts.join(" + ") : "—"
}

export default function FeesPage() {
  const { data, loading, error } = useSellerApi<PaymentsData>("/api/seller/payments")

  if (loading) return <SellerLoading label="Loading fee schedules…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  return (
    <div>
      <SellerPageHeader
        title="Fee Schedule"
        description="The marketplace fee schedules published for your tenant, by category and fee type."
        actionLabel="Export CSV"
        actionHref="/api/seller/payments/export?kind=fees"
      />
      <SellerTable
        rows={data.fees}
        empty={
          <div className="rounded-xl border bg-card p-6">
            <SellerEmptyState
              icon={Percent}
              title="No fee schedules published"
              description="Fee schedules are published by the platform from the admin Fees console. When a schedule is published for your tenant, its rates will appear here."
            />
          </div>
        }
        columns={[
          { header: "Fee type", cell: (f) => <span className="font-medium capitalize">{field(f, "fee_type").replace(/_/g, " ")}</span> },
          { header: "Category", cell: (f) => field(f, "category_name") },
          { header: "Rate", cell: (f) => feeValue(f) },
          { header: "Effective from", cell: (f) => fmtDate(f.effective_from) },
          { header: "Effective to", cell: (f) => fmtDate(f.effective_to) },
        ]}
      />
      <p className="mt-4 text-sm text-muted-foreground">
        Your seller agreement may set a commission rate specific to your account — see your
        Account profile for the rate on your seller record.
      </p>
    </div>
  )
}
