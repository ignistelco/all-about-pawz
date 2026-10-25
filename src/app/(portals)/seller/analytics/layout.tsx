"use client"

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"

export default function AnalyticsLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Analytics"
      description="Understand your sales, traffic, and growth opportunities."
    >
      {children}
    </SellerSectionShell>
  )
}
