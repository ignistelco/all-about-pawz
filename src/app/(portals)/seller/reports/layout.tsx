"use client"

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"

export default function ReportsLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Reports"
      description="Reports computed from your real records — run one and its summary lands here."
    >
      {children}
    </SellerSectionShell>
  )
}
