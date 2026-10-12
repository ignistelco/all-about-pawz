'use client'

import Link from "next/link"
import { Boxes, CheckCircle2, AlertTriangle, XCircle } from "lucide-react"
import { SellerEmptyState } from "@/components/pawz/seller/SellerShared"

const STATS = [
  { label: "Total SKUs", value: "0", icon: Boxes },
  { label: "In Stock", value: "0", icon: CheckCircle2 },
  { label: "Low Stock", value: "0", icon: AlertTriangle },
  { label: "Out of Stock", value: "0", icon: XCircle },
]

const LINKS = [
  { label: "Update stock levels", href: "/seller/inventory/stock", description: "Edit on-hand quantities for your SKUs." },
  { label: "Review replenishment", href: "/seller/inventory/replenishment", description: "AI-powered reorder recommendations." },
  { label: "Create WFS inbound shipment", href: "/seller/inventory/wfs-inbound", description: "Send inventory to the WFS warehouse." },
  { label: "Check low stock", href: "/seller/inventory/low-stock", description: "Items that need restocking soon." },
]

export default function InventoryOverviewPage() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {STATS.map((s) => (
          <div key={s.label} className="rounded-xl border bg-card p-5">
            <div className="flex items-center gap-2 text-muted-foreground">
              <s.icon className="h-4 w-4" />
              <span className="text-sm">{s.label}</span>
            </div>
            <p className="mt-2 text-3xl font-bold">{s.value}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {LINKS.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className="rounded-xl border bg-card p-5 transition-colors hover:bg-muted/50"
          >
            <p className="font-semibold">{l.label}</p>
            <p className="mt-1 text-sm text-muted-foreground">{l.description}</p>
          </Link>
        ))}
      </div>

      <div className="rounded-xl border bg-card p-6">
        <SellerEmptyState
          icon={Boxes}
          title="No inventory yet"
          description="Add products to your catalog and stock quantities will appear here."
          actionLabel="Go to Products"
          actionHref="/seller/products"
        />
      </div>
    </div>
  )
}
