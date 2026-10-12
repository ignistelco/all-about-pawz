"use client"

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"
import {
  LayoutDashboard,
  Boxes,
  ArrowLeftRight,
  BrainCircuit,
  Truck,
  AlertTriangle,
} from "lucide-react"

const TABS = [
  { id: "overview", label: "Overview", href: "/seller/inventory/overview", icon: LayoutDashboard },
  { id: "stock", label: "Stock", href: "/seller/inventory/stock", icon: Boxes },
  { id: "movements", label: "Movements", href: "/seller/inventory/movements", icon: ArrowLeftRight },
  { id: "replenishment", label: "Replenishment", href: "/seller/inventory/replenishment", icon: BrainCircuit },
  { id: "wfs-inbound", label: "WFS Inbound", href: "/seller/inventory/wfs-inbound", icon: Truck },
  { id: "low-stock", label: "Low Stock", href: "/seller/inventory/low-stock", icon: AlertTriangle },
]

export default function InventoryLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Inventory"
      description="Track stock levels, movements, replenishment, and inbound shipments."
      tabs={TABS}
    >
      {children}
    </SellerSectionShell>
  )
}
