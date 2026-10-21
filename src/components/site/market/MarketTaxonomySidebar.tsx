"use client"

import React, { useState } from "react"
import Link from "next/link"
import { SIDEBAR_ICONS } from "./market-ui"
import type { MarketSideNode } from "@/lib/shop/market-data"

// ---------------------------------------------------------------------------
// MarketTaxonomySidebar — the category pages' taxonomy browser (Task 3).
//
// SAME tree, order, and icons as the /shop landing's sidebar (built from the
// live taxonomy via getMarketSidebar), but every row is a REAL route link:
//   • live animals → /shop/<animal> (their live groups → /shop/<animal>/<group>)
//   • Aquatics / Farm & Ranch / the 7 intent categories have no live node —
//     they link to /shop where the landing filters them client-side. Never
//     a dead link.
//
// PARENTS FIRST, preselected to the current category:
//   /shop/dog       → "Dogs" row ACTIVE + expanded
//   /shop/dog/food  → "Dogs" expanded, "Food" sub ACTIVE
// The initial expanded state comes from the server (expandedKeys); the user
// can still collapse/expand any parent.
// ---------------------------------------------------------------------------

export function MarketTaxonomySidebar({
  nodes,
  activeKey,
  activeSubHref,
  expandedKeys: initialExpanded,
}: {
  nodes: MarketSideNode[]
  activeKey: string | null
  activeSubHref: string | null
  expandedKeys: string[]
}) {
  const [expandedKeys, setExpandedKeys] = useState<string[]>(initialExpanded)

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]))
  }

  return (
    <div className="taxonomy-tree" id="taxonomyTree">
      {nodes.map((node) => {
        const expanded = expandedKeys.includes(node.key)
        // Parent row is active when it IS the current page (no deeper sub
        // matched); when a sub is active the parent just stays expanded.
        const parentActive = activeSubHref == null && activeKey === node.key
        // Live animals navigate to their real department route; static/intent
        // nodes route to /shop (the landing's client filter covers them).
        const nodeHref = node.href ?? "/shop"
        return (
          <div className="sidebar-group" key={node.key}>
            {node.subs.length > 0 ? (
              <div className="sidebar-category-row">
                <Link
                  href={nodeHref}
                  className={`sidebar-category link ${parentActive ? "active" : ""}`}
                  aria-current={parentActive ? "page" : undefined}
                >
                  <span className="sidebar-left">
                    <span className="side-icon" aria-hidden="true">
                      {SIDEBAR_ICONS[node.icon] ?? SIDEBAR_ICONS.more}
                    </span>
                    <span>{node.label}</span>
                  </span>
                </Link>
                <button
                  type="button"
                  className="side-expander"
                  aria-expanded={expanded}
                  aria-label={`${expanded ? "Collapse" : "Expand"} ${node.label} subcategories`}
                  onClick={() => toggleExpand(node.key)}
                >
                  <span className="side-chevron">⌄</span>
                </button>
              </div>
            ) : (
              <Link
                href={nodeHref}
                className={`sidebar-category link ${parentActive ? "active" : ""}`}
                aria-current={parentActive ? "page" : undefined}
              >
                <span className="sidebar-left">
                  <span className="side-icon" aria-hidden="true">
                    {SIDEBAR_ICONS[node.icon] ?? SIDEBAR_ICONS.more}
                  </span>
                  <span>{node.label}</span>
                </span>
              </Link>
            )}
            {node.subs.length > 0 && expanded && (
              <div className="sidebar-subitems">
                {node.subs.map((sub) => {
                  const subHref = sub.href ?? "/shop"
                  const subActive = activeSubHref != null && sub.href === activeSubHref
                  return (
                    <Link
                      key={sub.label}
                      href={subHref}
                      className={`sidebar-subcategory link ${subActive ? "active" : ""}`}
                      aria-current={subActive ? "page" : undefined}
                    >
                      {sub.label}
                    </Link>
                  )
                })}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
