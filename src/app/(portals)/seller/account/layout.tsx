"use client"

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Account"
      description="Your seller profile, company details, team, security, and compliance."
    >
      {children}
    </SellerSectionShell>
  )
}
