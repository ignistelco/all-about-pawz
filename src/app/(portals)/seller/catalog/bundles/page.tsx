'use client'

// Bundles — variant groups flagged as bundles in their attributes
// (seller_variant_groups is the grouping mechanism bundles are built
// on). A group whose attributes mark it as a bundle renders here with
// its member definition; otherwise the page is an honest empty state.

import { Boxes } from "lucide-react"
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

function isBundle(g: Record<string, unknown>): boolean {
  const attrs = g.attributes
  if (!attrs || typeof attrs !== "object") return false
  const a = attrs as Record<string, unknown>
  return a.bundle === true || a.type === "bundle"
}

function membersLabel(g: Record<string, unknown>): string {
  const attrs = g.attributes as Record<string, unknown> | null
  const members = attrs?.members
  if (Array.isArray(members)) return `${members.length} item${members.length === 1 ? "" : "s"}`
  return "—"
}

export default function CatalogBundlesPage() {
  const { data, loading, error } = useSellerApi<CatalogData>("/api/seller/catalog")

  if (loading) return <SellerLoading label="Loading bundles…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  const bundles = data.variantGroups.filter(isBundle)

  if (bundles.length === 0) {
    return (
      <SellerLeafEmpty
        icon={Boxes}
        title="No bundles yet"
        description="Bundles let you sell two or more products together at a combined price. Bundle groups you create will appear here."
      />
    )
  }

  return (
    <SellerTable
      rows={bundles}
      empty={<></>}
      columns={[
        { header: "Bundle", cell: (g) => <span className="font-medium">{field(g, "name")}</span> },
        { header: "Contents", cell: (g) => membersLabel(g) },
        { header: "Updated", cell: (g) => fmtDate(g.updated_at || g.created_at) },
      ]}
    />
  )
}
