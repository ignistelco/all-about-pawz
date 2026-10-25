"use client"

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"

export default function TaxLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Tax"
      description="Your tax identity, the classifications and rates applied to your sales, and your tax documents."
    >
      {children}
    </SellerSectionShell>
  )
}
