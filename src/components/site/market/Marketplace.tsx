"use client"

// ---------------------------------------------------------------------------
// Marketplace — the /shop marketplace landing (Task 2; FINAL comp cascade
// pass, Task 2-a 2026-10-21).
//
// THE SHOP PAGE IS THE SHOP PAGE: the general homepage journey (hero, intent
// cards, shop-by-animal, AI steps, triage, care, loyalty, grooming, learn,
// education, newsletter) is REMOVED from /shop — the comp's marketplace-first
// layer deletes exactly those sections from this page. The home page (/)
// keeps its full journey; /shop renders ONLY the marketplace under the
// existing global chrome (utility bar → market header → … → footer):
//
//   #products
//     ├─ market-title-row  — "ALL ABOUT PAWZ / GLOBAL MARKETPLACE" eyebrow,
//     │                     h1 "Find their everyday good." + assurance chips
//     ├─ marketplace-search — 62px search bar (live filter; Enter submits to
//     │                     the REAL catalog search /shop?q=…)
//     ├─ #taxonomyShortcuts — 4-col grid of photo circles (real imagery,
//     │                     never emoji) routing to the live taxonomy
//     └─ catalog-layout    — sticky 270px category sidebar (the REAL live
//                           taxonomy tree) + toolbar (animal pills + sort +
//                           count) + the ALL-PRODUCTS #productGrid
//                           (48 per page; Load More appends — owner spec
//                           2026-10-22: /shop lists the whole catalog)
//
// EVERY control is wired to the REAL application:
//   • products/sellers/ratings/media come from the LIVE Supabase catalog
//     (first all-products page + taxonomy passed in as props from the
//     server page — never fake; further pages via /api/shop/products)
//   • the PDP quick-look overlay upgrades itself from /api/shop/pdp and
//     always falls back to the card's own catalog data
//   • live subcategories route to the REAL /shop/{animal}/{group} pages
//   • search submits to /shop?q=… (the real catalog search)
//   • Quick add / cart / guest checkout live in the shared overlay + chrome
// ---------------------------------------------------------------------------

import React, { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import type { MarketProduct, MarketUnifiedNode } from "@/lib/shop/market-data"
import { MarketChrome } from "./chrome"
import { MarketProductCard } from "./MarketProductCard"
import { MarketEditorial } from "./MarketEditorial"
import { AdSlot } from "@/components/ads/ad-slot"

// ------------------------------- constants ---------------------------------

/** The toolbar's animal pills (owner's written task doc: the pills stay
 *  visible; the first one reads "All products"). */
const ANIMAL_PILLS: { key: string; label: string }[] = [
  { key: "All", label: "All products" },
  { key: "Dog", label: "Dog" },
  { key: "Cat", label: "Cat" },
  { key: "Bird", label: "Bird" },
  { key: "Reptiles", label: "Reptiles" },
  { key: "Small Animal", label: "Small animal" },
]

// Taxonomy photo-circle shortcuts — real routes into the unified taxonomy
// (owner directive 2026-10-21: the marketplace is organized by the same 7
// categories as the Pet Education blog; the species circles route to the
// Animals category's live species pages).
type Shortcut = { label: string; href: string | null; src: string | null }
const SHORTCUTS: Shortcut[] = [
  { label: "Dogs", href: "/shop/dog", src: "https://images.unsplash.com/photo-1552053831-71594a27632d?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Cats", href: "/shop/cat", src: "https://images.unsplash.com/photo-1573865526739-10659fec78a5?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Birds", href: "/shop/bird", src: "https://images.unsplash.com/photo-1552728089-57bdde30beb3?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Small Pets", href: "/shop/small-pet", src: "https://images.unsplash.com/photo-1425082661705-1834bfd09dca?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Lizards", href: "/shop/reptile", src: "https://upload.wikimedia.org/wikipedia/commons/7/72/Curacao_Iguana_iguana_2021_3.jpg" },
  { label: "Fish", href: "/shop/fish", src: "https://images.unsplash.com/photo-1535591273668-578e31182c4f?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Aquatics", href: "/shop/fish", src: "https://images.unsplash.com/photo-1437622368342-7a3d73a34c8f?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Nutrition & Feeding", href: "/shop/nutrition-and-feeding", src: "https://images.unsplash.com/photo-1589924691995-400dc9ecc119?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Grooming & Hygiene", href: "/shop/grooming-and-hygiene", src: "https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Wellness & Health", href: "/shop/wellness-and-health", src: "https://images.unsplash.com/photo-1584820927498-cfe5211fd8bf?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Gear & Furniture", href: "/shop/gear-apparel-and-furniture", src: "https://images.unsplash.com/photo-1541599540903-216a46ca1dc0?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Apparel", href: "/shop/gear-apparel-and-furniture/apparel-and-accessories", src: "https://images.unsplash.com/photo-1599443015574-be5fe8a05783?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Travel & Outdoor", href: "/shop/travel-and-outdoor", src: "https://images.unsplash.com/photo-1472396961693-142e6e269027?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Play", href: "/shop/enrichment-and-play", src: "https://images.unsplash.com/photo-1535294435445-d7249524ef2e?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Animals", href: "/shop/animals", src: "https://images.unsplash.com/photo-1500595046743-cd271d694d30?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "More Categories", href: "/shop-by-animal", src: null },
]

// ===========================================================================
// THE COMPONENT
// ===========================================================================

export function Marketplace({
  initialItems,
  initialTotal,
  unifiedTree,
}: {
  /** Page 1 of the ALL PRODUCTS grid, server-rendered (getAllProductsPage). */
  initialItems: MarketProduct[]
  initialTotal: number
  /** The unified 7-category market tree (getUnifiedMarketTree). */
  unifiedTree: MarketUnifiedNode[]
}) {
  const router = useRouter()

  // ---- THE MARKETPLACE state ----
  const [animalPill, setAnimalPill] = useState("All")
  const [marketSearch, setMarketSearch] = useState("")
  const [sort, setSort] = useState("featured")

  // ---- THE ALL-PRODUCTS GRID (owner spec, 2026-10-22): /shop lists the
  //      whole catalog in pages of 48 served by /api/shop/products. The
  //      pills + sort re-fetch page 1 from the server; Load More appends
  //      the next page to what's already on screen. ----
  const [items, setItems] = useState<MarketProduct[]>(initialItems)
  const [total, setTotal] = useState(initialTotal)
  const [page, setPage] = useState(1)
  const [loadingMore, setLoadingMore] = useState(false)
  const [switching, setSwitching] = useState(false)

  const fetchPage = async (animal: string, sortKey: string, pageNum: number) => {
    const r = await fetch(
      `/api/shop/products?animal=${encodeURIComponent(animal)}&sort=${encodeURIComponent(sortKey)}&page=${pageNum}`,
    )
    if (!r.ok) throw new Error(`products page ${pageNum} failed`)
    return (await r.json()) as { items: MarketProduct[]; total: number }
  }

  // Pill / sort changes re-fetch page 1 (the server owns filtering + order —
  // a client filter over one loaded page would misrepresent the catalog).
  const firstRun = useRef(true)
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false
      return
    }
    let cancelled = false
    setSwitching(true)
    fetchPage(animalPill, sort, 1)
      .then((d) => {
        if (cancelled) return
        setItems(d.items ?? [])
        setTotal(d.total ?? 0)
        setPage(1)
      })
      .catch(() => {
        if (cancelled) return
        setItems([])
        setTotal(0)
      })
      .finally(() => {
        if (!cancelled) setSwitching(false)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animalPill, sort])

  const loadMore = async () => {
    if (loadingMore || switching || items.length >= total) return
    setLoadingMore(true)
    try {
      const next = page + 1
      const d = await fetchPage(animalPill, sort, next)
      const more = d.items ?? []
      setItems((prev) => {
        const seen = new Set(prev.map((p) => `${p.id}-${p.slug}`))
        return [...prev, ...more.filter((p) => !seen.has(`${p.id}-${p.slug}`))]
      })
      setPage(next)
      if (typeof d.total === "number") setTotal(d.total)
    } catch {
      // Keep what's loaded — the button stays put so the user can retry.
    } finally {
      setLoadingMore(false)
    }
  }

  // #product-{slug} deep links are migrated to the REAL product page by
  // <HashProductRedirect /> (path-based routing — the SPA overlay is dead).

  // ---- search: Enter submits to the REAL
  //      catalog search (/shop?q=… — the SearchResults branch) ----
  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const q = marketSearch.trim()
    if (q) {
      router.push(`/shop?q=${encodeURIComponent(q)}`)
    }
  }

  // ---- sidebar behavior ----
  const handleShortcut = (s: Shortcut) => {
    if (!s.href) {
      // "More Categories" — jump to the taxonomy browser (the sidebar).
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      document.querySelector(".category-sidebar")?.scrollIntoView({ behavior: reduced ? "auto" : "smooth" })
      return
    }
    router.push(s.href)
  }

  // =========================================================================
  // RENDER — the marketplace ONLY (the home journey lives on /, not /shop)
  // =========================================================================

  return (
    <MarketChrome>
      {/* ================================================================
          THE MARKETPLACE — title row, search bar, taxonomy shortcuts,
          catalog layout (sidebar + toolbar + grid)
          ================================================================ */}
      <section className="content section market-section" id="products">
        <div className="container">
          {/* Market title row — the marketplace's own masthead */}
          <div className="market-title-row">
            <div>
              <div className="eyebrow">ALL ABOUT PAWZ / GLOBAL MARKETPLACE</div>
              <h1>
                Find their <em>everyday good.</em>
              </h1>
              <p>Discover products for every animal, compare options, and shop with confidence.</p>
            </div>
            <div className="market-assurance">
              <span>✓ Seller details</span>
              <span>✓ Clear product information</span>
              <span>✓ Guest checkout design</span>
            </div>
          </div>

          {/* Search — Enter submits to the real catalog search (/shop?q=…).
              The grid itself is server-paged, so typing does not filter it:
              a filter over one loaded page would misrepresent the catalog.
              The form ALSO carries a native GET path (action + named input):
              before hydration — or if JS fails — Enter performs a real
              navigation to /shop?q=… instead of a no-op reload of /shop
              (the input had no name, so the native submit carried no
              query at all and the page appeared not to respond). Once
              hydrated, handleSearchSubmit takes over with router.push. */}
          <form className="marketplace-search" onSubmit={handleSearchSubmit} role="search" action="/shop" method="get">
            <span aria-hidden="true">⌕</span>
            <input
              type="search"
              id="marketplaceSearch"
              name="q"
              placeholder="Search for products, brands and more…"
              aria-label="Search products, brands and categories"
              value={marketSearch}
              onChange={(e) => setMarketSearch(e.target.value)}
            />
          </form>

          {/* Taxonomy shortcuts — photo circles (real photography, never emoji);
              every circle routes to a REAL unified-taxonomy page. */}
          <div className="taxonomy-shortcuts" id="taxonomyShortcuts" aria-label="Featured categories">
            {SHORTCUTS.map((s) => (
              <button
                key={s.label}
                type="button"
                className="animal-shortcut"
                aria-label={s.href ? `Shop ${s.label}` : "More categories"}
                onClick={() => handleShortcut(s)}
              >
                <span className="animal-circle">
                  {s.src ? (
                    <img src={s.src} alt={s.label} loading="lazy" referrerPolicy="no-referrer" />
                  ) : (
                    <span className="more-dots" aria-hidden="true">
                      •••
                    </span>
                  )}
                </span>
                <span>{s.label}</span>
              </button>
            ))}
          </div>

          <div className="catalog-layout landing-layout">
            {/* NO category-tree sidebar on the marketplace landing (owner,
                2026-10-25): the full 7-animal tree dumped beside the grid
                duplicated the taxonomy circles above it — "you didn't used
                to see every category dumped on every page; that defeats
                the purpose of the tiles." The circles + the animal pages'
                own branch sidebars carry category navigation; this layout
                is results (+ the far-right ad rail when one serves). */}

            {/* CATALOG RESULTS */}
            <div className="catalog-results">
              <div className="toolbar market-toolbar">
                <div className="filters" role="group" aria-label="Filter products">
                  {ANIMAL_PILLS.map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      className={`chip ${animalPill === p.key ? "active" : ""}`}
                      onClick={() => setAnimalPill(p.key)}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <label className="sortlabel">
                  Sort{" "}
                  <select
                    id="productSort"
                    aria-label="Sort products"
                    value={sort}
                    onChange={(e) => setSort(e.target.value)}
                  >
                    <option value="featured">Featured</option>
                    <option value="price-low">Price: low to high</option>
                    <option value="price-high">Price: high to low</option>
                    <option value="rating">Top rated</option>
                  </select>
                </label>
                <span className="productcount" id="productCount" aria-live="polite">
                  {total.toLocaleString("en-US")} product
                  {total === 1 ? "" : "s"}
                  {animalPill !== "All" ? ` · ${animalPill}` : ""}
                </span>
              </div>

              {items.length > 0 ? (
                <>
                  <div className="products marketgrid" id="productGrid">
                    {items.slice(0, 8).map((p) => (
                      <MarketProductCard key={`${p.id}-${p.slug}`} item={p} />
                    ))}
                    {/* Ad Center in-grid slot (BL-5) — a full-width row
                        BETWEEN cards, never above the content. Renders
                        nothing unless a campaign targets plp_in_grid. */}
                    {items.length > 4 ? (
                      <div className="plp-in-grid-slot">
                        <AdSlot placement="plp_in_grid" />
                      </div>
                    ) : null}
                    {items.slice(8).map((p) => (
                      <MarketProductCard key={`${p.id}-${p.slug}`} item={p} />
                    ))}
                  </div>
                  {items.length < total ? (
                    <div
                      className="marketloadmore"
                      style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 14, marginTop: 28 }}
                    >
                      <button type="button" className="btn" onClick={loadMore} disabled={loadingMore || switching}>
                        {loadingMore ? "Loading…" : "Load more products"}
                      </button>
                      <span aria-live="polite">
                        Showing {items.length.toLocaleString("en-US")} of {total.toLocaleString("en-US")}
                      </span>
                    </div>
                  ) : null}
                  {/* Ad Center below-grid slot (BL-5) — beneath the grid
                      and its pagination, per the reserved layout. */}
                  <div className="plp-below-grid-slot">
                    <AdSlot placement="plp_below_grid" />
                  </div>
                </>
              ) : (
                <div className="marketempty" role="status">
                  {total === 0 && !switching ? (
                    <>
                      <p>The marketplace catalog could not be loaded just now.</p>
                      <p>
                        Explore the departments:{" "}
                        <Link href="/shop/dog">Dogs</Link> · <Link href="/shop/cat">Cats</Link> ·{" "}
                        <Link href="/shop/bird">Birds</Link> · <Link href="/shop/reptile">Reptiles</Link>{" "}
                        · <Link href="/shop/small-pet">Small pets</Link> · <Link href="/shop/fish">Fish</Link>
                      </p>
                    </>
                  ) : (
                    <>
                      <p>No products match this selection yet.</p>
                      <p>
                        <button
                          type="button"
                          className="marketempty-reset"
                          onClick={() => {
                            setAnimalPill("All")
                            setMarketSearch("")
                          }}
                        >
                          Reset the marketplace
                        </button>{" "}
                        or{" "}
                        <Link href="/shop" scroll={false}>
                          browse the whole marketplace ↗
                        </Link>
                      </p>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Ad Center right rail (BL-5) — the far-right rail the
                layout reserves for ads. Occupies its grid column only
                when a campaign actually serves into plp_right_rail
                (see market.css :has rules); never above the content. */}
            <aside className="catalog-ad-rail" aria-label="Sponsored">
              <AdSlot placement="plp_right_rail" />
              {/* shop_sidebar (Ads v2 finish): the shop layout has no
                  left ad slot — the left column is the filter sidebar
                  per Sunny's ruled layout (sidebar left = filters,
                  ads far right and between cards, never above
                  content) — so shop_sidebar mounts here, in the
                  right rail stack under plp_right_rail. */}
              <AdSlot placement="shop_sidebar" />
            </aside>
          </div>
        </div>
      </section>

      {/* ================================================================
          BENEATH THE GRID — the comp's final marketplace journey. Extracted
          2026-10-28 into MarketEditorial (single source) so the SAME three
          bands close the home page and every category/subcategory page —
          owner placement directive. #care/#learn/#education stay hidden on
          /shop per the comp's marketplace-first layer — these three ride
          between the grid and the teal newsletter band above the footer.
          ================================================================ */}
      <MarketEditorial />

    </MarketChrome>
  )
}
