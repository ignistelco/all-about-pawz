"use client"

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"

export default function PricingLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Pricing"
      description="Edit prices, run automations, and monitor your competitive position."
    >
      {children}
    </SellerSectionShell>
  )
}
