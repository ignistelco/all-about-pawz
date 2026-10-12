'use client'

import { Loader2, ShieldAlert } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { useReturnsData, field, formatDate, centsToDollars } from "../_components/useReturnsData"

export default function DisputesPage() {
  const { data, loading, error } = useReturnsData()

  return (
    <div>
      <SellerPageHeader
        title="Disputes"
        description="Chargebacks and payment disputes filed against your orders."
      />
      {loading ? (
        <div className="flex min-h-[300px] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : error || !data ? (
        <p className="text-sm text-destructive">Couldn't load disputes: {error}</p>
      ) : data.disputes.length === 0 ? (
        <SellerEmptyState
          icon={ShieldAlert}
          title="No disputes"
          description={
            data.tables.disputes
              ? "No chargebacks or payment disputes have been filed against your orders."
              : "Dispute records aren't wired to this portal yet. Once connected, chargebacks and payment disputes will be listed here."
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-medium">Dispute</th>
                <th className="px-4 py-3 font-medium">Order</th>
                <th className="px-4 py-3 font-medium text-right">Amount</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Date</th>
              </tr>
            </thead>
            <tbody>
              {data.disputes.map((d: any, i: number) => (
                <tr key={field(d, "id") + i} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="px-4 py-3 font-medium">#{field(d, "id").slice(0, 8)}</td>
                  <td className="px-4 py-3">#{field(d, "order_id", "orderId").slice(0, 8)}</td>
                  <td className="px-4 py-3 text-right font-medium">
                    {centsToDollars(d.amount_cents ?? d.amount)}
                  </td>
                  <td className="px-4 py-3 capitalize">{field(d, "status").replace(/_/g, " ")}</td>
                  <td className="px-4 py-3 text-muted-foreground">{formatDate(d.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
