'use client'

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"

export default function ReturnsLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Returns"
      description="Handle return requests, set return rules, and track refunds and disputes."
    >
      {children}
    </SellerSectionShell>
  )
}
