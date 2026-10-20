"use client"

import React, { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { PdpOverlay, type PdpOpenState } from "./PdpOverlay"
import { MarketProductCard } from "./MarketProductCard"
import type { MarketGridItem } from "./market-ui"

// ---------------------------------------------------------------------------
// MarketPlpGrid — the category pages' catalog body (Task 3): the market
// search bar scoped to this category + the catalog layout (taxonomy sidebar
// + filter rail LEFT, results RIGHT) + the borderless market grid + the PDP
// quick-look overlay.
//
// The GRID DATA comes from the server (Plp's queryTaxProducts/facets flow —
// filters, sort and pagination all resolve server-side from URL params and
// arrive as element props: sidebar / toolbar / chips / pagination rendered
// by the server inside this layout). The only client-side behaviors are the
// ones the /shop landing also has:
//   • the marketplace-search bar filters the CURRENT grid client-side
//   • card clicks open the PdpOverlay quick-look (real API + pool fallback)
//   • #product-{slug} deep links open the overlay on first load
// ---------------------------------------------------------------------------

export function MarketPlpGrid({
  items,
  sidebar,
  toolbar,
  chips,
  pagination,
  children,
  /** Category label for the empty-state copy (e.g. "Dog Supplies"). */
  scopeLabel,
}: {
  items: MarketGridItem[]
  /** The market taxonomy sidebar + filter rail (server/client elements). */
  sidebar?: React.ReactNode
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
  const [marketSearch, setMarketSearch] = useState("")
  const [pdpState, setPdpState] = useState<PdpOpenState | null>(null)

  const openPdp = (item: MarketGridItem, scrollTarget: "top" | "comments" = "top") => {
    setPdpState({ slug: item.slug, fallback: item, scrollTarget })
  }

  // #product-{slug} deep link on first load — same contract as /shop.
  useEffect(() => {
    const m = window.location.hash.match(/^#product-(.+)$/)
    if (!m) return
    const slug = decodeURIComponent(m[1])
    const item = items.find((p) => p.slug === slug)
    if (item) {
      setPdpState({ slug: item.slug, fallback: item, scrollTarget: "top" })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const visible = useMemo(() => {
    const q = marketSearch.trim().toLowerCase()
    if (!q) return items
    return items.filter((p) =>
      `${p.name} ${p.kind} ${p.sellerName}`.toLowerCase().includes(q),
    )
  }, [items, marketSearch])

  return (
    <>
      {/* Live client-side filter of the loaded grid — scoped to this category */}
      <label className="marketplace-search">
        <span aria-hidden="true">⌕</span>
        <input
          type="search"
          id="marketplaceSearch"
          placeholder={`Search ${scopeLabel ? `${scopeLabel} — p` : "P"}roducts, brands and more…`}
          aria-label={`Search products in ${scopeLabel || "this category"}`}
          value={marketSearch}
          onChange={(e) => setMarketSearch(e.target.value)}
        />
      </label>

      <div className="catalog-layout" id="products">
        {sidebar && (
          <aside className="category-sidebar" aria-label="Browse categories">
            <h3>Browse categories</h3>
            {sidebar}
          </aside>
        )}

        <div className="catalog-results">
          {children}
          {toolbar}
          {chips}

          {visible.length > 0 ? (
            <div className="products marketgrid" id="productGrid">
              {visible.map((p) => (
                <MarketProductCard key={p.id} item={p} onOpen={openPdp} />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="marketempty" role="status">
              <p>{scopeLabel ? `No products in ${scopeLabel} yet.` : "No products here yet."}</p>
              <p>
                New arrivals land regularly — explore the departments:{" "}
                <Link href="/shop/dog">Dogs</Link> · <Link href="/shop/cat">Cats</Link> ·{" "}
                <Link href="/shop/bird">Birds</Link> · <Link href="/shop/reptile">Reptiles</Link> ·{" "}
                <Link href="/shop/small-pet">Small pets</Link> · <Link href="/shop/fish">Fish</Link>
              </p>
            </div>
          ) : (
            <div className="marketempty" role="status">
              <p>No products match this search.</p>
              <p>
                <button
                  type="button"
                  className="marketempty-reset"
                  onClick={() => setMarketSearch("")}
                >
                  Clear the search
                </button>{" "}
                or browse the full{" "}
                <Link href="/shop">marketplace ↗</Link>
              </p>
            </div>
          )}

          {pagination}
        </div>
      </div>

      <PdpOverlay
        state={pdpState}
        related={items}
        onClose={() => setPdpState(null)}
        onOpenItem={(item, target) => openPdp(item, target ?? "top")}
      />
    </>
  )
}
