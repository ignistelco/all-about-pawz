"use client"

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"

export default function PaymentsLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Payments"
      description="Track your balance, payouts, fees, and tax documents."
    >
      {children}
    </SellerSectionShell>
  )
}
