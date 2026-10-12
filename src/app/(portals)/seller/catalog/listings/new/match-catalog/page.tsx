'use client'

import Link from "next/link"
import { ArrowLeft, ScanSearch } from "lucide-react"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"

export default function MatchCatalogPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <Link
        href="/seller/catalog/listings/new"
        className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back to creation methods
      </Link>
      <div className="mb-6">
        <h2 className="text-lg font-semibold">Add Listing — Match Catalog</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Search the platform catalog and match your product to an existing listing.
        </p>
      </div>
      <SellerLeafEmpty
        icon={ScanSearch}
        title="Catalog matching isn't connected yet"
        description="The platform catalog search isn't wired up, so there is nothing to match against. Use the single or express form to create a new listing instead."
      />
    </div>
  )
}
