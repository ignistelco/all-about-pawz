'use client'

import { SellerSectionShell } from "@/components/pawz/seller/SellerSectionShell"

export default function SellerCatalogLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <SellerSectionShell
      title="Catalog"
      description="Manage your product catalog: listings, variants, bundles, media, categories, imports, and listing quality."
    >
      {children}
    </SellerSectionShell>
  )
}
