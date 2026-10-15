"use client"

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"
import {
  LayoutDashboard,
  PencilLine,
  Gauge,
  Sparkles,
  Trophy,
  Tag,
  Percent,
} from "lucide-react"

const TABS = [
  { id: "overview", label: "Overview", href: "/seller/pricing/overview", icon: LayoutDashboard },
  { id: "rules", label: "Rules", href: "/seller/pricing/rules", icon: PencilLine },
  { id: "bulk-editor", label: "Bulk Editor", href: "/seller/pricing/bulk-editor", icon: PencilLine },
  { id: "insights", label: "Insights", href: "/seller/pricing/pricing-insights", icon: Gauge },
  { id: "AutoPrice", label: "AutoPrice", href: "/seller/pricing/autoprice", icon: Sparkles },
  { id: "buy-box", label: "Buy Box", href: "/seller/pricing/buy-box", icon: Trophy },
  { id: "promotions", label: "Promotions", href: "/seller/pricing/promotions", icon: Tag },
  { id: "discounts", label: "Discounts", href: "/seller/pricing/discounts", icon: Percent },
]

export default function PricingLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Pricing"
      description="Edit prices, run automations, and monitor your competitive position."
      tabs={TABS}
    >
      {children}
    </SellerSectionShell>
  )
}
