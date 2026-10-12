'use client'

import { Gauge } from "lucide-react"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"

export default function CatalogQualityPage() {
  return (
    <div className="space-y-6">
      <SellerLeafEmpty
        icon={Gauge}
        title="Listing quality scores aren't available yet"
        description="Listing quality measures how complete and discoverable each listing is — titles, descriptions, images, attributes, and category placement. The quality scoring pipeline isn't connected yet, so scores and fix-it checklists will appear here once it's wired up."
      />
      <div className="rounded-xl border bg-card p-5">
        <h3 className="font-semibold">What listing quality covers</h3>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Completeness of required fields (title, description, images, price)</li>
          <li>Image quality and count per listing</li>
          <li>Correct category assignment</li>
          <li>Attribute coverage for variant-eligible listings</li>
          <li>Policy-sensitive content flags before review</li>
        </ul>
      </div>
    </div>
  )
}
