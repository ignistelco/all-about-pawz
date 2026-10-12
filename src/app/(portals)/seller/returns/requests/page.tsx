'use client'

import { Loader2, Inbox } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { useReturnsData, field, formatDate } from "../_components/useReturnsData"

export default function ReturnRequestsPage() {
  const { data, loading, error } = useReturnsData()

  return (
    <div>
      <SellerPageHeader
        title="Return requests"
        description="Requests from customers to send items back."
      />
      {loading ? (
        <div className="flex min-h-[300px] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : error || !data ? (
        <p className="text-sm text-destructive">Couldn't load requests: {error}</p>
      ) : data.requests.length === 0 ? (
        <SellerEmptyState
          icon={Inbox}
          title="No return requests"
          description={
            data.tables.return_requests
              ? "You're all caught up — there are no pending return requests."
              : "The return_requests table isn't wired yet, so requests can't be listed. Once it's connected, incoming requests will appear here."
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-medium">Request</th>
                <th className="px-4 py-3 font-medium">Order</th>
                <th className="px-4 py-3 font-medium">Reason</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Date</th>
              </tr>
            </thead>
            <tbody>
              {data.requests.map((r: any, i: number) => (
                <tr key={field(r, "id") + i} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="px-4 py-3 font-medium">#{field(r, "id").slice(0, 8)}</td>
                  <td className="px-4 py-3">#{field(r, "order_id", "orderId").slice(0, 8)}</td>
                  <td className="px-4 py-3 text-muted-foreground">{field(r, "reason", "return_reason")}</td>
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
