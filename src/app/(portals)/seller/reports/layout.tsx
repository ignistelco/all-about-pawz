"use client"

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"
import { ClipboardList, LayoutGrid, Tag, DollarSign, Shapes, Truck, ShoppingBag } from "lucide-react"

const TABS = [
  { id: "index", label: "All Reports", href: "/seller/reports", icon: ClipboardList },
  { id: "catalog", label: "Catalog", href: "/seller/reports/catalog", icon: LayoutGrid },
  { id: "pricing", label: "Pricing", href: "/seller/reports/pricing", icon: Tag },
  { id: "sales", label: "Sales", href: "/seller/reports/sales", icon: DollarSign },
  { id: "assortment", label: "Assortment", href: "/seller/reports/assortment", icon: Shapes },
  { id: "fulfillment", label: "Fulfillment", href: "/seller/reports/fulfillment", icon: Truck },
  { id: "orders", label: "Orders", href: "/seller/reports/orders", icon: ShoppingBag },
]

export default function ReportsLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Reports"
      description="Reports computed from your real records — run one and its summary lands here."
      tabs={TABS}
    >
      {children}
    </SellerSectionShell>
  )
}
