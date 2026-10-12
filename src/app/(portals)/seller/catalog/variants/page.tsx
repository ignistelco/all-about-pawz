'use client'

import { Layers } from "lucide-react"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"

export default function CatalogVariantsPage() {
  return (
    <SellerLeafEmpty
      icon={Layers}
      title="No variant groups yet"
      description="Variant groups let you link listings that differ by size, color, flavor, or other attributes so shoppers can switch between them. The variant_groups table isn't connected yet, so groups will appear here once it's wired up."
    />
  )
}
