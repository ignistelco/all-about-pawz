'use client'

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"

export default function OrdersLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Orders"
      description="Manage your incoming orders — acknowledge, ship, and track fulfillment."
    >
      {children}
    </SellerSectionShell>
  )
}
