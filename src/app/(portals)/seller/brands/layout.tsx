"use client"

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"

export default function BrandsLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Brands"
      description="The brands you own, the brands you're authorized to sell, and the privileges each authorization carries."
    >
      {children}
    </SellerSectionShell>
  )
}
