"use client"

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"
import { Gavel, Scale, ScrollText, History } from "lucide-react"

const TABS = [
  { id: "violations", label: "Violations", href: "/seller/governance/violations", icon: Gavel },
  { id: "appeals", label: "Appeals", href: "/seller/governance/appeals", icon: Scale },
  { id: "policies", label: "Policies", href: "/seller/governance/policies", icon: ScrollText },
  { id: "audit-log", label: "Audit Log", href: "/seller/governance/audit-log", icon: History },
]

export default function GovernanceLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Governance"
      description="Violations, appeals, marketplace policies, and your account activity."
      tabs={TABS}
    >
      {children}
    </SellerSectionShell>
  )
}
