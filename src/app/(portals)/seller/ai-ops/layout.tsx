"use client"

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"

export default function AiOpsLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="AI Ops"
      description="The AI that touches your store: what must be disclosed, which agents exist, and what you've used."
    >
      {children}
    </SellerSectionShell>
  )
}
