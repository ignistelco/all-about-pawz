"use client"

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"

export default function GovernanceLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Governance"
      description="Violations, appeals, marketplace policies, and your account activity."
    >
      {children}
    </SellerSectionShell>
  )
}
