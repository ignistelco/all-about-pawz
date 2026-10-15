"use client"

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"
import { Landmark, Tags, ReceiptText, FileText } from "lucide-react"

const TABS = [
  { id: "identity", label: "Tax Identity", href: "/seller/tax/identity", icon: Landmark },
  { id: "classifications", label: "Classifications", href: "/seller/tax/classifications", icon: Tags },
  { id: "sales-tax", label: "Sales Tax", href: "/seller/tax/sales-tax", icon: ReceiptText },
  { id: "1099", label: "1099 & Documents", href: "/seller/tax/1099", icon: FileText },
]

export default function TaxLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Tax"
      description="Your tax identity, the classifications and rates applied to your sales, and your tax documents."
      tabs={TABS}
    >
      {children}
    </SellerSectionShell>
  )
}
