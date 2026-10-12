'use client'

import { FolderTree } from "lucide-react"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"

export default function CatalogCategoriesPage() {
  return (
    <SellerLeafEmpty
      icon={FolderTree}
      title="No categories assigned yet"
      description="The category tree (from catalog_categories) lets you browse and assign your listings to platform categories. The category data isn't connected yet — the tree will appear here once it's wired up."
    />
  )
}
