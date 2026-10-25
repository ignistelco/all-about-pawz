"use client"

import React, { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { SlidersHorizontal, X } from "lucide-react"
import { MarketProductCard } from "./MarketProductCard"
import { MarketPromoBanner, pickMarketBannerItem, BANNER_EVERY } from "./MarketPromoBanner"
import { MarketFilters } from "./MarketFilters"
import { HashProductRedirect } from "./hash-product-redirect"
import type { MarketGridItem } from "./market-ui"
import type { FilterSection } from "@/lib/shop/types"
import type { AppliedUrl } from "@/components/site/shop/shop-sidebar"

// ---------------------------------------------------------------------------
// MarketPlpGrid — the category pages' catalog body (Task 3, rebuilt on the
// 2026-10-22 routing directive, filter drawer 2026-10-23):
//
//   • NO second search bar — the global header's search is the ONE search on
//     category pages (owner: the old in-grid "marketplace-search" was a
//     duplicate; the ad slider now occupies that slot on the page above).
//   • The catalog layout: taxonomy sidebar + facet rail LEFT, results RIGHT.
//   • The FILTER control is an icon that sits next to "Browse categories"
//     (owner directive) — clicking it opens a FLYOUT DRAWER (owner directive
//     2026-10-23: "when I click the filter icon I should see a flyout or
//     modal"), a slide-over panel with every facet section, clear-all and
//     instant-apply. Modeled on the original repo's PlpToolbar drawer.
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
  /** Facet sections — the filter drawer renders under this component's control. */
  filterSections?: FilterSection[]
  /** Applied URL state for the filter drawer. */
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
  const [drawerOpen, setDrawerOpen] = useState(false)
  const router = useRouter()
  const pathname = usePathname()
  const hasFilters = (filterSections?.length ?? 0) > 0
  const appliedCount = applied ? countApplied(applied) : 0

  // The FIRST filter toggle navigates from the ISR category route to its
  // /shop-filtered dynamic twin (proxy.ts rewrite) — a different tree
  // segment, so this component REMOUNTS and the drawer state would be lost
  // right as the shopper starts stacking facets. The session flag + the
  // filter-params URL restores the open drawer across that remount; every
  // later toggle stays on the same route (soft re-render, no remount).
  useEffect(() => {
    try {
      const flagged = sessionStorage.getItem(DRAWER_FLAG) === "1"
      const filtered = hasFilterParams()
      if (flagged && filtered) {
        // Intentional one-shot external-state restore (sessionStorage + URL),
        // not a cascading render: re-opens the drawer after the ISR →
        // /shop-filtered route remount so facet stacking is never interrupted.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setDrawerOpen(true)
      } else if (!filtered) {
        sessionStorage.removeItem(DRAWER_FLAG)
      }
    } catch {
      // sessionStorage unavailable — drawer just starts closed.
    }
  }, [])

  // Direct arrivals on a filtered URL (refresh, back button, a shared
  // link) are served the bare category page's cached shell: the proxy
  // rewrite to the /shop-filtered twin engages for client navigations,
  // not for the cached document, so the grid can disagree with the URL
  // (proven 2026-10-25: two controlled browser loads of ?brand=KONG
  // rendered the unfiltered 1,702-product grid with no chip). When the
  // URL carries filter params but the server rendered none of them,
  // re-request the route ONCE through the client router — that fetch
  // goes through the rewrite and remounts this page from the filtered
  // twin, the same remount the first drawer toggle performs. The
  // session flag (keyed by the exact URL) makes it one-shot: on the
  // twin the applied state is populated, so it can never loop.
  //
  // The navigation must CHANGE the URL: a replace to the identical URL
  // is a client-router no-op (verified live 2026-10-25 — the first
  // version of this rescue shipped exactly that and a controlled
  // browser load still rendered unfiltered). The rescue therefore
  // appends the codebase's benign bust param `v` (the URL parser
  // ignores single-char keys; the proxy counts any non-tracking param
  // as a filter param and rewrites the fetch to the twin). The `v`
  // guard stops the second mount — on the twin, sort-only URLs still
  // have an applied count of zero — from appending another marker.
  useEffect(() => {
    try {
      if (!applied) return
      if (appliedCount > 0) return
      if (!hasFilterParams()) return
      const params = new URLSearchParams(window.location.search)
      if (params.has("v")) return
      const key = `marketFilterRescue:${window.location.pathname}${window.location.search}`
      if (sessionStorage.getItem(key)) return
      sessionStorage.setItem(key, "1")
      params.set("v", "1")
      router.replace(`${window.location.pathname}?${params.toString()}`, { scroll: false })
    } catch {
      // sessionStorage unavailable — the first manual filter toggle
      // still lands the shopper on the filtered twin.
    }
    // Mount-only by design: this judges the SERVER render against the
    // URL once, at arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const openDrawer = () => {
    try {
      sessionStorage.setItem(DRAWER_FLAG, "1")
    } catch {}
    setDrawerOpen(true)
  }

  const closeDrawer = () => {
    try {
      sessionStorage.removeItem(DRAWER_FLAG)
    } catch {}
    setDrawerOpen(false)
  }

  const clearAll = () => {
    // Same URL-commit clear the legacy ShopSidebar performed — the server
    // re-resolves the grid with zero filters. The clean URL drops the
    // drawer flag on remount, so the grid is what the shopper sees.
    router.push(pathname, { scroll: false })
  }

  // Lock body scroll while the filter drawer is open (same contract as the
  // original repo's PlpToolbar mobile drawer).
  useEffect(() => {
    if (drawerOpen) {
      document.body.style.overflow = "hidden"
      return () => {
        document.body.style.overflow = ""
      }
    }
  }, [drawerOpen])

  // Escape closes the drawer.
  useEffect(() => {
    if (!drawerOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeDrawer()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [drawerOpen])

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
                  className={`filter-toggle${drawerOpen ? " open" : ""}`}
                  aria-expanded={drawerOpen}
                  aria-haspopup="dialog"
                  onClick={openDrawer}
                >
                  <SlidersHorizontal strokeWidth={2} aria-hidden="true" />
                  <span>Filter{appliedCount > 0 ? ` (${appliedCount})` : ""}</span>
                </button>
              )}
            </div>
            {sidebar}
          </aside>
        )}

        <div className="catalog-results">
          {/* Section heading for the results grid (heading contract,
              2026-10-23 SEO pass) — card titles are H3 beneath this. */}
          <h2 className="catalog-results-title">{scopeLabel ?? "Products"}</h2>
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

      {/* The FILTER FLYOUT — a slide-over drawer (owner directive
          2026-10-23). Instant-apply: every check pushes the same URL the
          legacy ShopSidebar built and the server re-resolves the grid; the
          drawer stays open so the shopper can stack facets. */}
      {hasFilters && drawerOpen && (
        <div
          className="market-filter-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Filter products"
        >
          <div
            className="market-filter-backdrop"
            onClick={closeDrawer}
            aria-hidden="true"
          />
          <div className="market-filter-panel">
            <div className="market-filter-panel-head">
              <p className="market-filter-panel-title">
                Filters{appliedCount > 0 && <span className="market-filters-count"> ({appliedCount})</span>}
              </p>
              <div className="market-filter-panel-actions">
                {appliedCount > 0 && (
                  <button
                    type="button"
                    className="market-filters-clear"
                    onClick={clearAll}
                  >
                    Clear all
                  </button>
                )}
                <button
                  type="button"
                  className="market-filter-close"
                  onClick={closeDrawer}
                  aria-label="Close filters"
                >
                  <X strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="market-filter-panel-body">
              {/* key = applied → the draft remounts in lockstep with the URL
                  after every server re-render (same contract as the original
                  repo's keyed ShopSidebar). */}
              <MarketFilters
                key={JSON.stringify(applied ?? EMPTY_APPLIED)}
                sections={filterSections!}
                applied={applied ?? EMPTY_APPLIED}
                hideHeader
              />
            </div>
          </div>
        </div>
      )}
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

/** Session flag that keeps the filter drawer open across the ISR →
 *  /shop-filtered route remount on the FIRST filter toggle. */
const DRAWER_FLAG = "marketFilterDrawer"

/** Any filter-ish param on the URL (same param rule as the proxy rewrite)? */
function hasFilterParams(): boolean {
  try {
    const params = new URLSearchParams(window.location.search)
    return [...params.keys()].some((k) => !/^(utm_|gclid|fbclid|msclkid|v)/.test(k))
  } catch {
    return false
  }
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
