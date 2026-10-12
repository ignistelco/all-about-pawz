"use client"

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"
import {
  LayoutDashboard,
  Users,
  Repeat2,
  Search,
  Tag,
  Boxes,
  ClipboardList,
  Rocket,
} from "lucide-react"

const TABS = [
  { id: "sales", label: "Sales", href: "/seller/analytics/sales", icon: LayoutDashboard },
  { id: "traffic", label: "Traffic", href: "/seller/analytics/traffic", icon: Users },
  { id: "conversion", label: "Conversion", href: "/seller/analytics/conversion", icon: Repeat2 },
  { id: "search-insights", label: "Search Insights", href: "/seller/analytics/search-insights", icon: Search },
  { id: "pricing-insights", label: "Pricing Insights", href: "/seller/analytics/pricing-insights", icon: Tag },
  { id: "inventory-insights", label: "Inventory Insights", href: "/seller/analytics/inventory-insights", icon: Boxes },
  { id: "reports", label: "Reports", href: "/seller/analytics/reports", icon: ClipboardList },
  { id: "success-hub", label: "Success Hub", href: "/seller/analytics/success-hub", icon: Rocket },
]

export default function AnalyticsLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Analytics"
      description="Understand your sales, traffic, and growth opportunities."
      tabs={TABS}
    >
      {children}
    </SellerSectionShell>
  )
}
