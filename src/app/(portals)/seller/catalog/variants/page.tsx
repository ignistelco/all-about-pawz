'use client'

// Variant groups — the seller's real groups from seller_variant_groups:
// named groups with their attribute definitions, used to link listings
// that differ by size, color, flavor, or other attributes.

import { Layers } from "lucide-react"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  fmtDate,
  field,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface CatalogData {
  variantGroups: Record<string, unknown>[]
}

function attrsLabel(attrs: unknown): string {
  if (!attrs || typeof attrs !== "object") return "—"
  const keys = Object.keys(attrs as Record<string, unknown>)
  return keys.length ? keys.join(", ") : "—"
}

export default function CatalogVariantsPage() {
  const { data, loading, error } = useSellerApi<CatalogData>("/api/seller/catalog")

  if (loading) return <SellerLoading label="Loading variant groups…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  if (data.variantGroups.length === 0) {
    return (
      <SellerLeafEmpty
        icon={Layers}
        title="No variant groups yet"
        description="Variant groups let you link listings that differ by size, color, flavor, or other attributes so shoppers can switch between them. Groups you create will appear here."
      />
    )
  }

  return (
    <SellerTable
      rows={data.variantGroups}
      empty={<></>}
      columns={[
        { header: "Group", cell: (g) => <span className="font-medium">{field(g, "name")}</span> },
        { header: "Attributes", cell: (g) => attrsLabel(g.attributes) },
        { header: "Updated", cell: (g) => fmtDate(g.updated_at || g.created_at) },
      ]}
    />
  )
}
