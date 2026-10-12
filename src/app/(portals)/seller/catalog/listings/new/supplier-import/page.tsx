'use client'

import Link from "next/link"
import { ArrowLeft, Truck } from "lucide-react"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"

export default function SupplierImportPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <Link
        href="/seller/catalog/listings/new"
        className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back to creation methods
      </Link>
      <div className="mb-6">
        <h2 className="text-lg font-semibold">Add Listing — Supplier Import</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Import products directly from a connected supplier&rsquo;s catalog.
        </p>
      </div>
      <SellerLeafEmpty
        icon={Truck}
        title="No supplier connections yet"
        description="Supplier import requires a connected supplier feed. Supplier connections aren&rsquo;t configured yet — use the single or express form to create listings in the meantime."
      />
    </div>
  )
}
