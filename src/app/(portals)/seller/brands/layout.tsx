"use client"

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"
import { Award, KeyRound, ShieldCheck } from "lucide-react"

const TABS = [
  { id: "registry", label: "Brand Registry", href: "/seller/brands/registry", icon: Award },
  { id: "privileges", label: "Privileges", href: "/seller/brands/privileges", icon: KeyRound },
  { id: "authorizations", label: "Authorizations", href: "/seller/brands/authorizations", icon: ShieldCheck },
]

export default function BrandsLayout({ children }: { children: React.ReactNode }) {
  return (
    <SellerSectionShell
      title="Brands"
      description="The brands you own, the brands you're authorized to sell, and the privileges each authorization carries."
      tabs={TABS}
    >
      {children}
    </SellerSectionShell>
  )
}
