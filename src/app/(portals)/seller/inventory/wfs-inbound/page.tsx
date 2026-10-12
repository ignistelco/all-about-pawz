'use client'

import { Truck, Plus } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"

export default function WfsInboundPage() {
  // Reads from wfs_inbound_shipments when that table exists.
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button
          type="button"
          disabled
          title="Available once WFS inbound shipments are supported"
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground opacity-50"
        >
          <Plus className="h-4 w-4" />
          Create shipment
        </button>
      </div>
      <div className="rounded-xl border bg-card p-6">
        <SellerEmptyState
          icon={Truck}
          title="No inbound shipments"
          description="Plan and track shipments of inventory to the WFS fulfillment warehouse here."
        />
      </div>
    </div>
  )
}
