'use client'

import { Loader2, AlertTriangle } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { useShippingData, field, formatDate } from "../_components/useShippingData"

export default function ShippingExceptionsPage() {
  const { data, loading, error } = useShippingData()

  return (
    <div>
      <SellerPageHeader
        title="Shipping exceptions"
        description="Deliveries that hit a problem — address issues, delays, lost packages."
      />
      {loading ? (
        <div className="flex min-h-[300px] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : error || !data ? (
        <p className="text-sm text-destructive">Couldn't load exceptions: {error}</p>
      ) : data.exceptions.length === 0 ? (
        <SellerEmptyState
          icon={AlertTriangle}
          title="No shipping exceptions"
          description={
            data.tables.shipping_exceptions
              ? "All of your shipments are moving normally — nothing needs attention."
              : "The shipping_exceptions table isn't wired yet. Once it's connected, deliveries with address issues, delays, or lost packages will be flagged here."
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-medium">Exception</th>
                <th className="px-4 py-3 font-medium">Order</th>
                <th className="px-4 py-3 font-medium">Type</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Date</th>
              </tr>
            </thead>
            <tbody>
              {data.exceptions.map((e: any, i: number) => (
                <tr key={field(e, "id") + i} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="px-4 py-3 font-medium">#{field(e, "id").slice(0, 8)}</td>
                  <td className="px-4 py-3">#{field(e, "order_id", "orderId").slice(0, 8)}</td>
                  <td className="px-4 py-3 capitalize">{field(e, "exception_type", "type").replace(/_/g, " ")}</td>
                  <td className="px-4 py-3 capitalize">{field(e, "status").replace(/_/g, " ")}</td>
                  <td className="px-4 py-3 text-muted-foreground">{formatDate(e.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
