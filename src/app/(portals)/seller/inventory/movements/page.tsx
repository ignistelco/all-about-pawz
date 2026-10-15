'use client'

// Movements — the seller's stock movement ledger
// (seller_inventory_movements): adjustments, sales, returns, and
// inbound receipts as recorded. The ledger is the source of truth
// behind the stock numbers.

import { ArrowLeftRight } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  fmtDateTime,
  field,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface InventoryData {
  movements: Record<string, unknown>[]
}

export default function InventoryMovementsPage() {
  const { data, loading, error } = useSellerApi<InventoryData>("/api/seller/inventory")

  if (loading) return <SellerLoading label="Loading stock movements…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  return (
    <SellerTable
      rows={data.movements}
      empty={
        <div className="rounded-xl border bg-card p-6">
          <SellerEmptyState
            icon={ArrowLeftRight}
            title="No stock movements yet"
            description="Adjustments, sales, returns, and inbound receipts will be recorded on this timeline as they happen."
          />
        </div>
      }
      columns={[
        { header: "When", cell: (m) => fmtDateTime(m.created_at) },
        { header: "Type", cell: (m) => <span className="font-medium capitalize">{field(m, "movement_type").replace(/_/g, " ")}</span> },
        { header: "SKU", cell: (m) => field(m, "sku") },
        {
          header: "Quantity",
          cell: (m) => {
            const q = Number(m.quantity ?? 0)
            return (
              <span className={q < 0 ? "text-red-600" : q > 0 ? "text-emerald-600" : ""}>
                {q > 0 ? `+${q}` : q}
              </span>
            )
          },
        },
        { header: "Notes", cell: (m) => <span className="text-muted-foreground">{field(m, "notes")}</span> },
      ]}
    />
  )
}
