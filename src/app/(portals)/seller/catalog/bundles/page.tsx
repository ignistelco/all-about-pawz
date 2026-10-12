'use client'

import { Boxes } from "lucide-react"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"

export default function CatalogBundlesPage() {
  return (
    <SellerLeafEmpty
      icon={Boxes}
      title="No bundles yet"
      description="Bundles let you sell two or more products together at a combined price. The bundle catalog isn't connected yet — bundles will appear here once the underlying data is wired up."
    />
  )
}
