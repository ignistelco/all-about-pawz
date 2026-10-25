"use client"

// CategoryBranchSidebar — the category page's LEFT RAIL, built in the
// Help Center sidebar's exact construction (owner directive 2026-10-25,
// after the flat recursive dump drifted from his canonical category
// system and he named the reference):
//   - every row is a LINK to its category page, with a chevron
//     expander beside it when it has children
//   - children nest under their parent behind a hairline border-l —
//     the line that shows the nesting
//   - only the ACTIVE TRAIL starts open; every other branch starts
//     closed and opens by its chevron
//   - the animal row and the department rows carry the category icon
//     set; deeper rows are text (the platform's sidebar pattern)
// Data = the page's whole animal branch from getCategorySidebar
// (animal → departments → subcategories → L4), pruned to nodes with
// products in their subtree, the active trail always kept.

import Link from "next/link"
import { useState } from "react"
import { usePathname } from "next/navigation"
import { SIDEBAR_ICONS } from "./market-ui"
import type { CategoryBranchNode, CategorySidebarData } from "@/lib/shop/market-data"

export function CategoryBranchSidebar({ data }: { data: CategorySidebarData }) {
  const pathname = usePathname() ?? ""
  return (
    <div className="taxonomy-tree category-branch" id="taxonomyTree">
      <BranchItem node={data.root} pathname={pathname} depth={0} />
    </div>
  )
}

function BranchItem({
  node,
  pathname,
  depth,
}: {
  node: CategoryBranchNode
  pathname: string
  depth: number
}) {
  const isExact = pathname === node.href
  const inTrail = isExact || pathname.startsWith(`${node.href}/`)
  const [open, setOpen] = useState(inTrail)
  const hasChildren = node.children.length > 0
  const rowClass = depth <= 1 ? "sidebar-category link" : "sidebar-subcategory link"

  return (
    <div className="branch-node">
      <div className="branch-row">
        <Link
          href={node.href}
          className={`${rowClass} ${isExact ? "active" : ""}`}
          aria-current={isExact ? "page" : undefined}
        >
          <span className="sidebar-left">
            {node.iconKey && (
              <span className="side-icon" aria-hidden="true">
                {SIDEBAR_ICONS[node.iconKey] ?? SIDEBAR_ICONS.more}
              </span>
            )}
            <span>{node.label}</span>
          </span>
        </Link>
        {hasChildren && (
          <button
            type="button"
            className="branch-expander"
            aria-expanded={open}
            aria-label={`${open ? "Collapse" : "Expand"} ${node.label} subcategories`}
            onClick={() => setOpen((v) => !v)}
          >
            <span className={`side-chevron ${open ? "open" : ""}`}>⌄</span>
          </button>
        )}
      </div>
      {open && hasChildren && (
        <div className="branch-children">
          {node.children.map((child) => (
            <BranchItem key={child.key} node={child} pathname={pathname} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  )
}
