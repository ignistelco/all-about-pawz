import React from "react"
import Link from "next/link"

// ---------------------------------------------------------------------------
// MarketCategoryHeader — the category pages' header (Task 3): the design's
// editorial header above the catalog:
//   • eyebrow  — "ALL ABOUT PAWZ / SHOP / {CATEGORY PATH}"
//   • h1       — the category displayName, serif (like the design's
//                "Find their everyday good.")
//   • breadcrumb line — Home / Shop / trail, as text links
//   • product count from the LIVE taxonomy node
// Server component (SEO surface).
// ---------------------------------------------------------------------------

export function MarketCategoryHeader({
  eyebrow,
  title,
  trail,
  count,
  blurb,
}: {
  eyebrow: string
  title: string
  /** Breadcrumb trail OUTSIDE Home/Shop, outermost first. */
  trail: { name: string; path: string }[]
  /** Live product count for this node (whole subtree). */
  count?: number | null
  blurb?: string | null
}) {
  return (
    <section className="category-header">
      <div className="container">
        <p className="micro">{eyebrow}</p>
        <h1>{title}</h1>
        <nav className="category-crumb" aria-label="Breadcrumb">
          <Link href="/">Home</Link>
          <span aria-hidden="true"> / </span>
          <Link href="/shop">Shop</Link>
          {trail.map((c) => (
            <React.Fragment key={c.path}>
              <span aria-hidden="true"> / </span>
              <Link href={c.path}>{c.name}</Link>
            </React.Fragment>
          ))}
        </nav>
        {blurb && <p className="category-blurb">{blurb}</p>}
        {count != null && count > 0 && (
          <p className="category-count">
            {count} {count === 1 ? "product" : "products"} — focused picks, easy to refine.
          </p>
        )}
      </div>
    </section>
  )
}
