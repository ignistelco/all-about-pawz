'use client'

import {
  SellerSectionShell,
  type SellerTab,
} from "@/components/pawz/seller/SellerSectionShell"
import {
  LayoutDashboard,
  Package,
  Layers,
  Boxes,
  Image as ImageIcon,
  FolderTree,
  Upload,
  Gauge,
  EyeOff,
} from "lucide-react"

const TABS: SellerTab[] = [
  { id: "overview", label: "Overview", href: "/seller/catalog/overview", icon: LayoutDashboard },
  { id: "listings", label: "Listings", href: "/seller/catalog/listings", icon: Package },
  { id: "variants", label: "Variants", href: "/seller/catalog/variants", icon: Layers },
  { id: "bundles", label: "Bundles", href: "/seller/catalog/bundles", icon: Boxes },
  { id: "media", label: "Media", href: "/seller/catalog/media", icon: ImageIcon },
  { id: "categories", label: "Categories", href: "/seller/catalog/categories", icon: FolderTree },
  { id: "imports", label: "Imports", href: "/seller/catalog/imports", icon: Upload },
  { id: "quality", label: "Quality", href: "/seller/catalog/quality", icon: Gauge },
  { id: "suppression", label: "Suppressions", href: "/seller/catalog/suppression", icon: EyeOff },
]

export default function SellerCatalogLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <SellerSectionShell
      title="Catalog"
      description="Manage your product catalog: listings, variants, bundles, media, categories, imports, and listing quality."
      tabs={TABS}
    >
      {children}
    </SellerSectionShell>
  )
}
