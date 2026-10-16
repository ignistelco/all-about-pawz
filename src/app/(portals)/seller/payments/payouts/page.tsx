'use client'

// Payouts — the seller's real payout record (seller_payouts, data-graph
// E1): every payout the platform scheduled or sent, with its status and
// the payout method it went to.

import { Banknote } from "lucide-react"
import { SellerPageHeader, SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  StatusPill,
  fmtDate,
  fmtDollars,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface PaymentsData {
  payouts: Record<string, unknown>[]
  methods: Record<string, unknown>[]
}

export default function PayoutsPage() {
  const { data, loading, error } = useSellerApi<PaymentsData>("/api/seller/payments")

  if (loading) return <SellerLoading label="Loading payouts…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  const methodLabel = (id: unknown) => {
    const m = data.methods.find((x) => String(x.id) === String(id))
    if (!m) return "—"
    // seller_payment_methods carries method_type + brand (no label/type
    // columns) — read the real fields, with the legacy names as fallback.
    const kind = String(m.label || m.method_type || m.type || "Method").replace(/_/g, " ")
    const brand = m.brand ? ` ${String(m.brand)}` : ""
    return `${kind}${brand}${m.last4 ? ` ····${String(m.last4)}` : ""}`
  }

  return (
    <div>
      <SellerPageHeader
        title="Payouts"
        description="Money sent from your seller wallet to your payout method."
        actionLabel="Manage payout methods"
        actionHref="/seller/payments/methods"
      />
      {data.payouts.length > 0 && (
        <p className="mb-4 text-sm">
          <a href="/api/seller/payments/export?kind=payouts" className="font-medium text-primary hover:underline">
            Export payouts as CSV
          </a>
        </p>
      )}
      <SellerTable
        rows={data.payouts}
        empty={
          <div className="rounded-xl border bg-card p-6">
            <SellerEmptyState
              icon={Banknote}
              title="No payouts yet"
              description="Payouts are scheduled from your settled wallet balance. When the platform sends one, it will appear here with its amount, status, and destination."
            />
          </div>
        }
        columns={[
          { header: "Scheduled", cell: (p) => fmtDate(p.scheduled_at || p.created_at) },
          { header: "Amount", cell: (p) => <span className="font-medium">{fmtDollars(p.amount)}</span> },
          { header: "Status", cell: (p) => <StatusPill value={p.status} /> },
          { header: "Method", cell: (p) => methodLabel(p.payout_method_id) },
          { header: "Paid", cell: (p) => fmtDate(p.paid_at) },
        ]}
      />
    </div>
  )
}
