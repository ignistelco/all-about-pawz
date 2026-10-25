"use client"

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"

export default function PerformanceLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Performance"
      description="Account health and the metrics that keep your seller status in good standing."
    >
      {children}
    </SellerSectionShell>
  )
}
