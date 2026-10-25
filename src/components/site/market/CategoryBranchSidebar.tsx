import Link from "next/link"
import { SIDEBAR_ICONS } from "./market-ui"
import type { CategorySidebarData, CategoryBranchNode } from "@/lib/shop/market-data"

// ---------------------------------------------------------------------------
// CategoryBranchSidebar — the category page's LEFT RAIL, scoped to the page's
// own branch (owner directive 2026-10-23, mirroring the original production
// repo's context-aware ShopSidebar):
//
//   Dogs                        ← ancestor row (link)
//   Grooming & Bathing          ← the page's category, ACTIVE, at the top level
//     Shampoos & Conditioners   ← its children under it (L3…L4)
//     Brushes & Combs
//     …
//
// A shopper deep in the product grid never scrolls back up to the circle
// strip — the whole aisle is one click away in the sticky rail. Rendered
// from getCategorySidebar (LIVE taxonomy, resolveTaxPath); server component
// (every row is a real crawlable <Link>).
// ---------------------------------------------------------------------------

export function CategoryBranchSidebar({ data }: { data: CategorySidebarData }) {
  return (
    <div className="taxonomy-tree category-branch" id="taxonomyTree">
      {data.ancestors.length > 0 && (
        <nav className="branch-ancestors" aria-label="Parent categories">
          {data.ancestors.map((a) => (
            <Link key={a.href} href={a.href} className="sidebar-ancestor link">
              {a.label}
            </Link>
          ))}
        </nav>
      )}
      <BranchNode node={data.root} iconKey={data.iconKey} depth={0} />

      {/* The drill-down's final level (owner spec): after the categories,
          the BRANDS carried in the current category. Each row filters
          this page's grid to that brand (the drawer's ?brand= param). */}
      {data.brands.length > 0 && (
        <div className="sidebar-group branch-brands">
          <p className="branch-brands-label">Brands in {data.brandsLabel}</p>
          <div className="sidebar-subitems">
            {data.brands.map((b) => (
              <Link key={b.name} href={b.href} className="sidebar-subcategory link branch-brand">
                {b.name} <span className="branch-brand-count">({b.count})</span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function BranchNode({
  node,
  iconKey,
  depth,
}: {
  node: CategoryBranchNode
  iconKey: string
  depth: number
}) {
  return (
    <div className="sidebar-group">
      {/* The branch root — the page's category at the TOP level, with the
          animal icon like the landing sidebar's animal rows. */}
      <Link
        href={node.href}
        className={`sidebar-category link ${node.active ? "active" : ""}`}
        aria-current={node.active ? "page" : undefined}
      >
        <span className="sidebar-left">
          <span className="side-icon" aria-hidden="true">
            {SIDEBAR_ICONS[iconKey] ?? SIDEBAR_ICONS.more}
          </span>
          <span>{node.label}</span>
        </span>
      </Link>

      {node.children.length > 0 && (
        <div className="sidebar-subitems">
          {node.children.map((child) => (
            <BranchChild key={child.key} node={child} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  )
}

/** Recursive child row — L3 and deeper, indented per depth (L4 nests one
 *  level in). The active row carries aria-current + the market active style. */
function BranchChild({ node, depth }: { node: CategoryBranchNode; depth: number }) {
  return (
    <>
      <Link
        href={node.href}
        className={`sidebar-subcategory link ${node.active ? "active" : ""}${depth > 1 ? " deep" : ""}`}
        aria-current={node.active ? "page" : undefined}
      >
        {node.label}
      </Link>
      {node.children.length > 0 &&
        node.children.map((child) => (
          <BranchChild key={child.key} node={child} depth={depth + 1} />
        ))}
    </>
  )
}
