'use client'

import { EyeOff } from "lucide-react"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"

export default function CatalogSuppressionPage() {
  return (
    <SellerLeafEmpty
      icon={EyeOff}
      title="No suppressed listings"
      description="Listings that violate platform policy or fail compliance checks are hidden from the storefront and appear here with the reason. You have no suppressed listings."
    />
  )
}
