"use client"

import React, { useMemo, useState } from "react"
import Link from "next/link"
import { SlidersHorizontal } from "lucide-react"
import { MarketProductCard } from "./MarketProductCard"
import { MarketPromoBanner, pickMarketBannerItem, BANNER_EVERY } from "./MarketPromoBanner"
import { MarketFilters } from "./MarketFilters"
import { HashProductRedirect } from "./hash-product-redirect"
import type { MarketGridItem } from "./market-ui"
import type { FilterSection } from "@/lib/shop/types"
import type { AppliedUrl } from "@/components/site/shop/shop-sidebar"

// ---------------------------------------------------------------------------
// MarketPlpGrid — the category pages' catalog body (Task 3, rebuilt on the
// 2026-10-22 routing directive):
//
//   • NO second search bar — the global header's search is the ONE search on
//     category pages (owner: the old in-grid "marketplace-search" was a
//     duplicate; the ad slider now occupies that slot on the page above).
//   • The catalog layout: taxonomy sidebar + facet rail LEFT, results RIGHT.
//   • The FILTER control is an icon that sits next to "Browse categories"
//     (owner directive) — it toggles the facet rail below the tree.
//   • The ad banner injects between grid rows after EVERY 12 cards (owner
//     spec: banner between grid rows; cadence 2026-10-22).
//   • Cards are REAL /products/<slug> links (path-based routing — hash
//     routing is dead; crawlers can follow every card).
//
// The GRID DATA comes from the server (Plp's queryTaxProducts/facets flow —
// filters, sort and pagination all resolve server-side from URL params and
// arrive as element props: toolbar / chips / pagination rendered by the
// server inside this layout). HashProductRedirect migrates any legacy
// #product-<slug> URL to the real route once, on mount.
// ---------------------------------------------------------------------------

export function MarketPlpGrid({
  items,
  sidebar,
  filterSections,
  applied,
  toolbar,
  chips,
  pagination,
  children,
  /** Category label for the empty-state copy (e.g. "Dog Supplies"). */
  scopeLabel,
}: {
  items: MarketGridItem[]
  /** The market taxonomy sidebar (server/client elements). */
  sidebar?: React.ReactNode
  /** Facet sections — the filter rail renders under this component's control. */
  filterSections?: FilterSection[]
  /** Applied URL state for the filter rail. */
  applied?: AppliedUrl
  /** The market toolbar (count + URL-param sort select). */
  toolbar?: React.ReactNode
  /** Active filter chips (server-rendered URL-param links). */
  chips?: React.ReactNode
  /** Server-rendered pagination links. */
  pagination?: React.ReactNode
  /** Extra server-rendered nodes (GA4 view_item_list island). */
  children?: React.ReactNode
  scopeLabel?: string
}) {
  const [filtersOpen, setFiltersOpen] = useState(false)
  const hasFilters = (filterSections?.length ?? 0) > 0

  const bannerItem = useMemo(() => pickMarketBannerItem(items), [items])

  // The banner renders after every 12 cards — between rows, never trailing:
  // a banner only appears when MORE cards follow it.
  const rows = useMemo(() => {
    const out: React.ReactNode[] = []
    items.forEach((p, i) => {
      out.push(<MarketProductCard key={`${p.id}-${p.slug}`} item={p} />)
      const after = i + 1
      if (bannerItem && after % BANNER_EVERY === 0 && after < items.length) {
        out.push(<MarketPromoBanner key={`banner-${after}`} item={bannerItem} />)
      }
    })
    return out
  }, [items, bannerItem])

  return (
    <>
      <HashProductRedirect />

      <div className="catalog-layout" id="products">
        {sidebar && (
          <aside className="category-sidebar" aria-label="Browse categories">
            <div className="sidebar-head">
              <h3>Browse categories</h3>
              {hasFilters && (
                <button
                  type="button"
                  className={`filter-toggle${filtersOpen ? " open" : ""}`}
                  aria-expanded={filtersOpen}
                  aria-controls="marketFilterRail"
                  onClick={() => setFiltersOpen((o) => !o)}
                >
                  <SlidersHorizontal strokeWidth={2} aria-hidden="true" />
                  <span>Filter{applied && countApplied(applied) > 0 ? ` (${countApplied(applied)})` : ""}</span>
                </button>
              )}
            </div>
            {sidebar}
            {hasFilters && filtersOpen && (
              <div id="marketFilterRail">
                <MarketFilters sections={filterSections!} applied={applied ?? EMPTY_APPLIED} hideHeader />
              </div>
            )}
          </aside>
        )}

        <div className="catalog-results">
          {children}
          {toolbar}
          {chips}

          {items.length > 0 ? (
            <div className="products marketgrid" id="productGrid">
              {rows}
            </div>
          ) : (
            <div className="marketempty" role="status">
              <p>{scopeLabel ? `No products in ${scopeLabel} yet.` : "No products here yet."}</p>
              <p>
                New arrivals land regularly — explore the departments:{" "}
                <Link href="/shop/dog">Dogs</Link> · <Link href="/shop/cat">Cats</Link> ·{" "}
                <Link href="/shop/bird">Birds</Link> · <Link href="/shop/reptile">Reptiles</Link> ·{" "}
                <Link href="/shop/small-pet">Small pets</Link> · <Link href="/shop/fish">Fish</Link>
              </p>
            </div>
          )}

          {pagination}
        </div>
      </div>
    </>
  )
}

const EMPTY_APPLIED: AppliedUrl = {
  minPrice: "",
  maxPrice: "",
  priceBucket: null,
  rating: null,
  availability: [],
  facets: {},
  q: "",
}

function countApplied(a: AppliedUrl): number {
  const facetCount = Object.values(a.facets).reduce((s, vs) => s + vs.length, 0)
  return (
    (a.minPrice.trim() ? 1 : 0) +
    (a.maxPrice.trim() ? 1 : 0) +
    (a.priceBucket ? 1 : 0) +
    (a.rating ? 1 : 0) +
    a.availability.length +
    facetCount +
    (a.q.trim() ? 1 : 0)
  )
}
