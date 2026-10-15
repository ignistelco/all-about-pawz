'use client'

// WFS inbound — the seller's inbound shipments to the fulfillment
// warehouse (seller_wfs_inbound_shipments). Creating a shipment starts
// from stock you hold — the flow begins in the stock editor — and
// shipments the platform records appear here with tracking.

import Link from "next/link"
import { Truck } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  StatusPill,
  field,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface InventoryData {
  inbound: Record<string, unknown>[]
}

export default function WfsInboundPage() {
  const { data, loading, error } = useSellerApi<InventoryData>("/api/seller/inventory")

  if (loading) return <SellerLoading label="Loading inbound shipments…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Link
          href="/seller/inventory/stock"
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          Prepare a shipment from stock
        </Link>
      </div>
      <SellerTable
        rows={data.inbound}
        empty={
          <div className="rounded-xl border bg-card p-6">
            <SellerEmptyState
              icon={Truck}
              title="No inbound shipments"
              description="Plan and track shipments of inventory to the WFS fulfillment warehouse here. Shipments you send will appear with their reference, carrier, and status."
            />
          </div>
        }
        columns={[
          { header: "Reference", cell: (s) => <span className="font-medium">{field(s, "shipment_ref")}</span> },
          { header: "Status", cell: (s) => <StatusPill value={s.status} /> },
          { header: "Carrier", cell: (s) => field(s, "carrier") },
          { header: "Tracking", cell: (s) => field(s, "tracking_number") },
        ]}
      />
    </div>
  )
}
