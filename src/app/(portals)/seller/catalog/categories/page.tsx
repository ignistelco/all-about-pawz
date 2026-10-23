'use client'

// Categories — the tenant's real category tree (taxonomy_nodes, served
// by /api/seller/catalog) with the seller's own permissions and approval
// state per category
// (seller_category_permissions / seller_category_approvals, data-graph
// B3): which categories they may list in, which need Pro, and which
// approvals are pending or decided.

import { FolderTree } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"
import {
  SellerLoading,
  SellerLoadError,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface CatalogData {
  categories: Record<string, unknown>[]
  categoryPermissions: Record<string, unknown>[]
  categoryApprovals: Record<string, unknown>[]
}

export default function CatalogCategoriesPage() {
  const { data, loading, error } = useSellerApi<CatalogData>("/api/seller/catalog")

  if (loading) return <SellerLoading label="Loading categories…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  if (data.categories.length === 0 && data.categoryPermissions.length === 0) {
    return (
      <SellerLeafEmpty
        icon={FolderTree}
        title="No categories assigned yet"
        description="The platform's category tree and your permissions for each category will appear here. Category permissions are granted by the platform as part of activation."
      />
    )
  }

  const byParent = new Map<string, Record<string, unknown>[]>()
  for (const c of data.categories) {
    const parent = c.parent_id ? String(c.parent_id) : "root"
    if (!byParent.has(parent)) byParent.set(parent, [])
    byParent.get(parent)!.push(c)
  }
  const nameOf = (id: string) => {
    const c = data.categories.find((x) => String(x.id) === id)
    return c ? String(c.name) : id
  }
  const approvalFor = (nodeId: unknown) =>
    data.categoryApprovals.find((a) => String(a.node_id) === String(nodeId))

  const renderTree = (parent: string, depth: number): React.ReactNode[] =>
    (byParent.get(parent) || []).map((c) => {
      const approval = approvalFor(c.id)
      return (
        <div key={String(c.id)}>
          <div
            className="flex items-center justify-between border-b py-2.5 last:border-0"
            style={{ paddingLeft: `${depth * 20}px` }}
          >
            <span className="text-sm font-medium">{String(c.name)}</span>
            <span className="flex items-center gap-2">
              {c.is_active === false && <Badge variant="outline">Inactive</Badge>}
              {approval && (
                <Badge variant={approval.status === "approved" ? "default" : "secondary"}>
                  Approval: {String(approval.status)}
                </Badge>
              )}
            </span>
          </div>
          {renderTree(String(c.id), depth + 1)}
        </div>
      )
    })

  return (
    <div className="space-y-6">
      {data.categories.length > 0 && (
        <div className="rounded-xl border bg-card px-5 py-2">{renderTree("root", 0)}</div>
      )}

      {data.categoryPermissions.length > 0 && (
        <div>
          <h3 className="mb-3 font-semibold">Your category permissions</h3>
          <ul className="divide-y rounded-xl border bg-card">
            {data.categoryPermissions.map((cp, i) => (
              <li key={String(cp.id ?? i)} className="flex items-center justify-between px-5 py-3 text-sm">
                <span className="font-medium">
                  {String(cp.category_key || "").includes("-")
                    ? nameOf(String(cp.category_key))
                    : String(cp.category_key || "").replace(/_/g, " ")}
                </span>
                <span className="flex items-center gap-2">
                  <Badge variant={cp.is_allowed ? "default" : "outline"}>
                    {cp.is_allowed ? "Allowed" : "Not allowed"}
                  </Badge>
                  {cp.requires_pro ? <Badge variant="secondary">Requires Pro</Badge> : null}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
