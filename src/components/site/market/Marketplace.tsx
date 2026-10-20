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
//                           count) + the 8-card #productGrid
//
// EVERY control is wired to the REAL application:
//   • products/sellers/ratings/media come from the LIVE Supabase catalog
//     (pool + taxonomy passed in as props from the server page — never fake)
//   • the PDP quick-look overlay upgrades itself from /api/shop/pdp and
//     always falls back to the pool data
//   • live subcategories route to the REAL /shop/{animal}/{group} pages
//   • search submits to /shop?q=… (the real catalog search)
//   • Quick add / cart / guest checkout live in the shared overlay + chrome
// ---------------------------------------------------------------------------

import React, { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import type { MarketProduct, MarketSideNode, MarketTaxonomy } from "@/lib/shop/market-data"
import { MarketChrome } from "./chrome"
import { PdpOverlay, type PdpOpenState } from "./PdpOverlay"
import { MarketProductCard } from "./MarketProductCard"
import { SIDEBAR_ICONS, matchesNode, wordsFor } from "./market-ui"

// ------------------------------- constants ---------------------------------

/** The marketplace landing renders EXACTLY 8 cards (4 × 2) — the comp's own
 *  count. Deep browsing happens on the live category pages. */
const LANDING_GRID_CAP = 8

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

// Taxonomy photo-circle shortcuts — the comp's exact photography mapping.
type Shortcut = { label: string; nodeKey: string; src: string | null }
const SHORTCUTS: Shortcut[] = [
  { label: "Dogs", nodeKey: "Dogs", src: "https://images.unsplash.com/photo-1552053831-71594a27632d?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Cats", nodeKey: "Cats", src: "https://images.unsplash.com/photo-1573865526739-10659fec78a5?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Birds", nodeKey: "Birds", src: "https://images.unsplash.com/photo-1552728089-57bdde30beb3?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Small Pets", nodeKey: "Small Pets", src: "https://images.unsplash.com/photo-1425082661705-1834bfd09dca?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Lizards", nodeKey: "Reptiles", src: "https://upload.wikimedia.org/wikipedia/commons/7/72/Curacao_Iguana_iguana_2021_3.jpg" },
  { label: "Fish", nodeKey: "Fish", src: "https://images.unsplash.com/photo-1535591273668-578e31182c4f?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Aquatics", nodeKey: "Aquatics", src: "https://images.unsplash.com/photo-1437622368342-7a3d73a34c8f?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Farm & Ranch", nodeKey: "Farm", src: "https://images.unsplash.com/photo-1500595046743-cd271d694d30?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Outdoor & Travel", nodeKey: "Outdoor", src: "https://images.unsplash.com/photo-1472396961693-142e6e269027?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Pet Care & Health", nodeKey: "Health", src: "https://images.unsplash.com/photo-1584820927498-cfe5211fd8bf?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Toys & Training", nodeKey: "Toys", src: "https://images.unsplash.com/photo-1535294435445-d7249524ef2e?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Grooming & Hygiene", nodeKey: "Grooming", src: "https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Food & Treats", nodeKey: "Food", src: "https://images.unsplash.com/photo-1589924691995-400dc9ecc119?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Bedding & Crates", nodeKey: "Bedding", src: "https://images.unsplash.com/photo-1541599540903-216a46ca1dc0?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "Apparel & Accessories", nodeKey: "Apparel", src: "https://images.unsplash.com/photo-1599443015574-be5fe8a05783?auto=format&fit=crop&w=360&h=360&q=85" },
  { label: "More Categories", nodeKey: "", src: null },
]

// ===========================================================================
// THE COMPONENT
// ===========================================================================

export function Marketplace({
  pool,
  taxonomy,
}: {
  pool: MarketProduct[]
  taxonomy: MarketTaxonomy
}) {
  const router = useRouter()
  const nodes = taxonomy.nodes

  // ---- THE MARKETPLACE state ----
  const [animalPill, setAnimalPill] = useState("All")
  const [sideKey, setSideKey] = useState("All")
  const [sideSub, setSideSub] = useState<string | null>(null)
  const [expandedKeys, setExpandedKeys] = useState<string[]>([])
  const [marketSearch, setMarketSearch] = useState("")
  const [sort, setSort] = useState("featured")

  // ---- PDP overlay state (rendering + API live in the shared PdpOverlay) ----
  const [pdpState, setPdpState] = useState<PdpOpenState | null>(null)
  const openPdp = (item: MarketProduct, scrollTarget: "top" | "comments" = "top") => {
    setPdpState({ slug: item.slug, fallback: item, scrollTarget })
  }

  // ---- derived: the visible grid (capped at the landing's 8) ----
  const activeNode = useMemo(() => nodes.find((n) => n.key === sideKey) ?? null, [nodes, sideKey])

  const visible = useMemo(() => {
    let list = pool
    if (animalPill !== "All") {
      list = list.filter((p) => p.animal === animalPill)
    }
    if (activeNode && activeNode.key !== "All") {
      list = list.filter((p) => matchesNode(p, activeNode))
    }
    if (sideSub) {
      const words = wordsFor(sideSub)
      if (words.length > 0) {
        list = list.filter((p) => {
          const hay = `${p.name} ${p.kind} ${p.group ?? ""}`.toLowerCase()
          return words.some((w) => hay.includes(w))
        })
      }
    }
    const q = marketSearch.trim().toLowerCase()
    if (q) {
      list = list.filter((p) =>
        `${p.name} ${p.kind} ${p.group ?? ""} ${p.sellerName}`.toLowerCase().includes(q),
      )
    }
    let sorted = list
    switch (sort) {
      case "price-low":
        sorted = [...list].sort((a, b) => a.priceCents - b.priceCents)
        break
      case "price-high":
        sorted = [...list].sort((a, b) => b.priceCents - a.priceCents)
        break
      case "rating":
        sorted = [...list].sort((a, b) => (b.ratingAvg ?? 0) - (a.ratingAvg ?? 0))
        break
      default:
        break
    }
    return sorted.slice(0, LANDING_GRID_CAP)
  }, [pool, animalPill, activeNode, sideSub, marketSearch, sort])

  // #product-{slug} deep link on first load.
  useEffect(() => {
    const m = window.location.hash.match(/^#product-(.+)$/)
    if (!m) return
    const slug = decodeURIComponent(m[1])
    const item = pool.find((p) => p.slug === slug)
    if (item) {
      openPdp(item)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---- search: live filter while typing; Enter submits to the REAL
  //      catalog search (/shop?q=… — the SearchResults branch) ----
  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const q = marketSearch.trim()
    if (q) {
      router.push(`/shop?q=${encodeURIComponent(q)}`)
    }
  }

  // ---- sidebar behavior ----
  const scrollToProducts = () => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    document.querySelector("#products")?.scrollIntoView({ behavior: reduced ? "auto" : "smooth" })
  }

  const handleSideNode = (node: MarketSideNode) => {
    setSideKey(node.key)
    setSideSub(null)
    if (node.subs.length > 0) {
      setExpandedKeys((prev) => (prev.includes(node.key) ? prev : [...prev, node.key]))
    }
    scrollToProducts()
  }

  const handleSideSub = (node: MarketSideNode, sub: { label: string; href: string | null }) => {
    if (sub.href) {
      // REAL category page (live taxonomy node).
      router.push(sub.href)
      return
    }
    setSideKey(node.key)
    setSideSub(sub.label)
    scrollToProducts()
  }

  const handleShortcut = (s: Shortcut) => {
    if (!s.nodeKey) {
      // "More Categories" — jump to the taxonomy browser (the sidebar).
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      document.querySelector(".category-sidebar")?.scrollIntoView({ behavior: reduced ? "auto" : "smooth" })
      return
    }
    setSideKey(s.nodeKey)
    setSideSub(null)
    const node = nodes.find((n) => n.key === s.nodeKey)
    if (node && node.subs.length > 0) {
      setExpandedKeys((prev) => (prev.includes(node.key) ? prev : [...prev, node.key]))
    }
    scrollToProducts()
  }

  // =========================================================================
  // RENDER — the marketplace ONLY (the home journey lives on /, not /shop)
  // =========================================================================

  const shortcutLabel = (nodeKey: string) => nodes.find((n) => n.key === nodeKey)?.label ?? nodeKey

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

          {/* Search — live client-side filter of the loaded pool; Enter
              submits to the real catalog search (/shop?q=…) */}
          <form className="marketplace-search" onSubmit={handleSearchSubmit} role="search">
            <span aria-hidden="true">⌕</span>
            <input
              type="search"
              id="marketplaceSearch"
              placeholder="Search for products, brands and more…"
              aria-label="Search products, brands and categories"
              value={marketSearch}
              onChange={(e) => setMarketSearch(e.target.value)}
            />
          </form>

          {/* Taxonomy shortcuts — photo circles (real photography, never emoji) */}
          <div className="taxonomy-shortcuts" id="taxonomyShortcuts" aria-label="Featured categories">
            {SHORTCUTS.map((s) => (
              <button
                key={s.label}
                type="button"
                className="animal-shortcut"
                aria-label={s.src ? `Filter products: ${shortcutLabel(s.nodeKey)}` : "More categories"}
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

          <div className="catalog-layout">
            {/* CATEGORY SIDEBAR — the taxonomy browser (the nav) */}
            <aside className="category-sidebar" aria-label="Browse categories">
              <h3>Browse categories</h3>
              <div className="taxonomy-tree" id="taxonomyTree">
                {nodes.map((node) => {
                  const expanded = expandedKeys.includes(node.key)
                  const active = sideKey === node.key
                  return (
                    <div className="sidebar-group" key={node.key}>
                      <button
                        type="button"
                        className={`sidebar-category ${active ? "active" : ""}`}
                        aria-expanded={node.subs.length > 0 ? expanded : undefined}
                        onClick={() => handleSideNode(node)}
                      >
                        <span className="sidebar-left">
                          <span className="side-icon" aria-hidden="true">
                            {SIDEBAR_ICONS[node.icon] ?? SIDEBAR_ICONS.more}
                          </span>
                          <span>{node.label}</span>
                        </span>
                        {node.subs.length > 0 && <span className="side-chevron">⌄</span>}
                      </button>
                      {node.subs.length > 0 && expanded && (
                        <div className="sidebar-subitems">
                          {node.subs.map((sub) => (
                            <button
                              key={sub.label}
                              type="button"
                              className={`sidebar-subcategory ${sideSub === sub.label ? "active" : ""}`}
                              onClick={() => handleSideSub(node, sub)}
                            >
                              {sub.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </aside>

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
                  {String(visible.length).padStart(2, "0")} product
                  {visible.length === 1 ? "" : "s"}
                  {activeNode && activeNode.key !== "All" ? ` · ${activeNode.label}` : ""}
                </span>
              </div>

              {visible.length > 0 ? (
                <div className="products marketgrid" id="productGrid">
                  {visible.map((p) => (
                    <MarketProductCard key={p.id} item={p} onOpen={openPdp} />
                  ))}
                </div>
              ) : (
                <div className="marketempty" role="status">
                  {pool.length === 0 ? (
                    <>
                      <p>The marketplace catalog is loading its first picks.</p>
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
                            setSideKey("All")
                            setSideSub(null)
                            setMarketSearch("")
                          }}
                        >
                          Reset the marketplace
                        </button>{" "}
                        or{" "}
                        <Link href={activeNode?.href ?? "/shop"} scroll={false}>
                          browse the full department ↗
                        </Link>
                      </p>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ================================================================
          BENEATH THE GRID — the comp's final marketplace journey (blocks
          visible after the product grid: loyalty band, grooming section,
          the ordering promise). #care/#learn/#education stay hidden on
          /shop per the comp's marketplace-first layer — these three ride
          between the grid and the teal newsletter band above the footer.
          ================================================================ */}
      <section className="loyalty-band" id="loyalty" aria-labelledby="loyalty-title">
        <div className="container">
          <div className="loyalty-intro">
            <div>
              <div className="eyebrow">Little extras. Better care.</div>
              <h2 id="loyalty-title">
                More ways to care.
                <br />
                <em>More reasons to return.</em>
              </h2>
            </div>
            <p>Save on the things you order often, automate repeat deliveries, or give another pet parent room to choose.</p>
          </div>
          <div className="loyalty-row">
            <Link className="loyalty-link" href="/gift-cards">
              <span className="loyalty-index">01</span>
              <span className="loyalty-copy">
                <strong>Gift cards</strong>
                <small>A thoughtful gift for pet parents: let them choose the products their companion needs most.</small>
              </span>
              <span className="loyalty-arrow" aria-hidden="true">↗</span>
            </Link>
            <Link className="loyalty-link" href="/subscriptions">
              <span className="loyalty-index">02</span>
              <span className="loyalty-copy">
                <strong>Subscriptions</strong>
                <small>Get daily discounts on eligible orders with a membership built for regular pet shopping—think Prime-style savings for your pet essentials.</small>
              </span>
              <span className="loyalty-arrow" aria-hidden="true">↗</span>
            </Link>
            <Link className="loyalty-link" href="/docs">
              <span className="loyalty-index">03</span>
              <span className="loyalty-copy">
                <strong>Reship &amp; order help</strong>
                <small>Automate everyday purchases with scheduled reshipments, so the food, litter, treats, and other essentials you use regularly can arrive on a routine.</small>
              </span>
              <span className="loyalty-arrow" aria-hidden="true">↗</span>
            </Link>
          </div>
        </div>
      </section>

      <section className="grooming-section" id="grooming" aria-labelledby="grooming-title">
        <div className="container">
          <div className="grooming-heading">
            <div>
              <div className="eyebrow">Grooming / care that shows</div>
              <h2 id="grooming-title">
                A little refresh.
                <br />
                <em>A lot of comfort.</em>
              </h2>
            </div>
            <div className="grooming-side">
              <p>From a tidy trim to a full spa-day reset, find the services that help your companion feel their best.</p>
              <Link className="orange-link" href="/book">
                Explore grooming options <span>↗</span>
              </Link>
            </div>
          </div>
          <div className="grooming-layout">
            <div className="grooming-photo">
              <img
                src="https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?auto=format&fit=crop&w=1100&q=85"
                alt="Dog receiving professional grooming care"
                loading="lazy"
              />
              <div className="grooming-photo-caption">
                <span>Thoughtful care, nose to tail</span>
                <span>01 / Grooming</span>
              </div>
            </div>
            <div className="grooming-services" role="list">
              <Link className="grooming-service" href="/book" role="listitem">
                <span className="grooming-no">01</span>
                <span className="grooming-detail">
                  <strong>Grooming</strong>
                  <small>Haircuts, styling, and full grooms</small>
                </span>
                <span className="grooming-arrow">↗</span>
              </Link>
              <Link className="grooming-service" href="/book" role="listitem">
                <span className="grooming-no">02</span>
                <span className="grooming-detail">
                  <strong>Bath &amp; spa</strong>
                  <small>De-shedding, deep cleanse, and more</small>
                </span>
                <span className="grooming-arrow">↗</span>
              </Link>
              <Link className="grooming-service" href="/book" role="listitem">
                <span className="grooming-no">03</span>
                <span className="grooming-detail">
                  <strong>Nail &amp; paw care</strong>
                  <small>Nail trims, paw balm, and pawdicures</small>
                </span>
                <span className="grooming-arrow">↗</span>
              </Link>
              <Link className="grooming-service" href="/book" role="listitem">
                <span className="grooming-no">04</span>
                <span className="grooming-detail">
                  <strong>Add-on services</strong>
                  <small>Teeth brushing, de-tangling, fragrance &amp; more</small>
                </span>
                <span className="grooming-arrow">↗</span>
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="service-promise" id="ordering" aria-labelledby="promise-title">
        <div className="container">
          <div className="promise-head">
            <div className="eyebrow">Good care, made simpler</div>
            <h2 id="promise-title">
              The details matter.
              <br />
              <em>We make them easier.</em>
            </h2>
            <p>Save on everyday orders, schedule repeat deliveries, and get clear help when an order needs attention.</p>
          </div>
          <div className="promise-list">
            <article className="promise-item">
              <span className="promise-number">01 / ORDERING</span>
              <div className="promise-main">
                <h3>Subscriptions that save.</h3>
                <p>Subscriptions are for savings: get daily discounts on eligible orders with a Prime-style membership for pet essentials. Choose the products that suit your pet and check the membership terms for eligible savings.</p>
                <Link href="/subscriptions" className="orange-link">
                  Explore subscription perks <span>↗</span>
                </Link>
              </div>
              <div className="promise-mark" aria-hidden="true">
                <svg viewBox="0 0 48 48">
                  <path d="M8 13h5l4 20h19l5-14H16" />
                  <circle cx="20" cy="39" r="2" />
                  <circle cx="34" cy="39" r="2" />
                  <path d="M22 7v10m-5-5h10" />
                </svg>
              </div>
            </article>
            <article className="promise-item" id="shipping">
              <span className="promise-number">02 / RESHIP</span>
              <div className="promise-main">
                <h3>Reship everyday essentials.</h3>
                <p>Set up recurring delivery for the products you use every day. Reship is designed to automate repeat purchases, helping keep essentials on schedule without having to remember each reorder.</p>
                <Link href="/subscriptions" className="orange-link">
                  Explore Reship <span>↗</span>
                </Link>
              </div>
              <div className="promise-mark" aria-hidden="true">
                <svg viewBox="0 0 48 48">
                  <path d="M5 12h24v22H5zM29 20h8l7 8v6H29z" />
                  <circle cx="14" cy="36" r="4" />
                  <circle cx="36" cy="36" r="4" />
                  <path d="M34 24h5" />
                </svg>
              </div>
            </article>
            <article className="promise-item" id="delivery">
              <span className="promise-number">03 / DELIVERY GUARANTEE</span>
              <div className="promise-main">
                <h3>Order help when you need it.</h3>
                <p>Need help with a delivery or an order? Find the next step for a missing, delayed, damaged, or incorrect item. Return eligibility and timing depend on the seller&rsquo;s published policy.</p>
                <Link href="/docs" className="orange-link">
                  Get order support <span>↗</span>
                </Link>
              </div>
              <div className="promise-mark" aria-hidden="true">
                <svg viewBox="0 0 48 48">
                  <path d="M24 5 40 11v12c0 10-7 16-16 20C15 39 8 33 8 23V11z" />
                  <path d="m16 24 5 5 11-12" />
                </svg>
              </div>
            </article>
          </div>
        </div>
      </section>

      {/* PDP quick-look overlay — shared component (real API + pool fallback) */}
      <PdpOverlay
        state={pdpState}
        related={pool}
        onClose={() => setPdpState(null)}
        onOpenItem={(item, target) => openPdp(item as MarketProduct, target ?? "top")}
      />
    </MarketChrome>
  )
}
