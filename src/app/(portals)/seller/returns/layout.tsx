'use client'

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"
import { LayoutDashboard, Inbox, ScrollText, Wallet, ShieldAlert, BarChart3 } from "lucide-react"

const tabs = [
  { id: "overview", label: "Overview", href: "/seller/returns/overview", icon: LayoutDashboard },
  { id: "requests", label: "Requests", href: "/seller/returns/requests", icon: Inbox },
  { id: "rules", label: "Rules", href: "/seller/returns/rules", icon: ScrollText },
  { id: "refunds", label: "Refunds", href: "/seller/returns/refunds", icon: Wallet },
  { id: "disputes", label: "Disputes", href: "/seller/returns/disputes", icon: ShieldAlert },
  { id: "insights", label: "Insights", href: "/seller/returns/insights", icon: BarChart3 },
]

export default function ReturnsLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Returns"
      description="Handle return requests, set return rules, and track refunds and disputes."
      tabs={tabs}
    >
      {children}
    </SellerSectionShell>
  )
}
