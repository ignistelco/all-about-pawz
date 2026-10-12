'use client'

import { Loader2, Wallet } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { useReturnsData, field, formatDate, centsToDollars } from "../_components/useReturnsData"

export default function RefundsPage() {
  const { data, loading, error } = useReturnsData()

  return (
    <div>
      <SellerPageHeader
        title="Refunds"
        description="Every refund issued against your orders."
      />
      {loading ? (
        <div className="flex min-h-[300px] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : error || !data ? (
        <p className="text-sm text-destructive">Couldn't load refunds: {error}</p>
      ) : data.refunds.length === 0 ? (
        <SellerEmptyState
          icon={Wallet}
          title="No refunds issued"
          description={
            data.tables.refunds
              ? "You haven't issued any refunds yet."
              : "Refund records aren't wired to this portal yet. Once connected, every refund against your orders will be listed here."
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-medium">Refund</th>
                <th className="px-4 py-3 font-medium">Order</th>
                <th className="px-4 py-3 font-medium text-right">Amount</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Date</th>
              </tr>
            </thead>
            <tbody>
              {data.refunds.map((r: any, i: number) => (
                <tr key={field(r, "id") + i} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="px-4 py-3 font-medium">#{field(r, "id").slice(0, 8)}</td>
                  <td className="px-4 py-3">#{field(r, "order_id", "orderId").slice(0, 8)}</td>
                  <td className="px-4 py-3 text-right font-medium">
                    {centsToDollars(r.amount_cents ?? r.amount)}
                  </td>
                  <td className="px-4 py-3 capitalize">{field(r, "status").replace(/_/g, " ")}</td>
                  <td className="px-4 py-3 text-muted-foreground">{formatDate(r.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
