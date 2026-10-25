"use client"

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"

export default function InventoryLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Inventory"
      description="Track stock levels, movements, replenishment, and inbound shipments."
    >
      {children}
    </SellerSectionShell>
  )
}
