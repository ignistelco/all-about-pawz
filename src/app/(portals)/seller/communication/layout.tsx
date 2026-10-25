"use client"

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"

export default function CommunicationLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Communication"
      description="Buyer messages, the seller community forum, and notification preferences."
    >
      {children}
    </SellerSectionShell>
  )
}
