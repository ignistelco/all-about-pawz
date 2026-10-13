'use client'

import { Loader2, Tag } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { useShippingData, field, formatDate } from "../_components/useShippingData"

export default function LabelsPage() {
  const { data, loading, error } = useShippingData()

  return (
    <div>
      <SellerPageHeader
        title="Shipping labels"
        description="History of labels purchased for your orders."
      />
      {loading ? (
        <div className="flex min-h-[300px] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : error || !data ? (
        <p className="text-sm text-destructive">Couldn't load labels: {error}</p>
      ) : data.labels.length === 0 ? (
        <SellerEmptyState
          icon={Tag}
          title="No labels yet"
          description={
            data.tables.shipping_labels
              ? "Labels you purchase from the order pages will be listed here with tracking numbers."
              : "The shipping_labels table isn't wired yet. Once it's connected, every label you buy will be listed here with its tracking number."
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-medium">Label</th>
                <th className="px-4 py-3 font-medium">Order</th>
                <th className="px-4 py-3 font-medium">Carrier</th>
                <th className="px-4 py-3 font-medium">Tracking</th>
                <th className="px-4 py-3 font-medium">Date</th>
              </tr>
            </thead>
            <tbody>
              {data.labels.map((l: any, i: number) => (
                <tr key={field(l, "id") + i} className="border-b last:border-0 hover:bg-muted/30">
                  <td className="px-4 py-3 font-medium">
                    <div>#{field(l, "id").slice(0, 8)}</div>
                    {l.label_url ? (
                      <a href={l.label_url} target="_blank" rel="noopener noreferrer" className="text-xs font-normal underline">
                        View / print carrier label
                      </a>
                    ) : (
                      <div className="text-xs font-normal text-muted-foreground">No label file stored</div>
                    )}
                  </td>
                  <td className="px-4 py-3">#{field(l, "order_id", "orderId").slice(0, 8)}</td>
                  <td className="px-4 py-3">{field(l, "carrier", "carrier_name")}</td>
                  <td className="px-4 py-3 font-mono text-xs">{field(l, "tracking_number", "trackingNumber")}</td>
                  <td className="px-4 py-3 text-muted-foreground">{formatDate(l.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
