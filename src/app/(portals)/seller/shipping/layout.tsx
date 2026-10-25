'use client'

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"

export default function ShippingLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Shipping"
      description="Set up shipping templates, connect carriers, and track delivery performance."
    >
      {children}
    </SellerSectionShell>
  )
}
