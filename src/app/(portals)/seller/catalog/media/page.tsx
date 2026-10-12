'use client'

import { Image as ImageIcon } from "lucide-react"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"

export default function CatalogMediaPage() {
  return (
    <SellerLeafEmpty
      icon={ImageIcon}
      title="No media yet"
      description="Your listing images and videos will live here in the media library. The listing_media table isn't connected yet — media added through the listing editor will appear here once it's wired up."
    />
  )
}
