import Link from "next/link"
import { X, ChevronLeft, ChevronRight, PawPrint } from "lucide-react"
import {
  getMerchCollections,
  getFilterSections,
  queryProducts,
  parseSearchParams,
  formatCents,
  type NavCategory,
  type MerchKey,
  type SortKey,
} from "@/lib/shop/catalog"
import { queryTaxProducts, getTaxFacets, getNodeFacetSections, type TaxProduct } from "@/lib/shop/taxonomy-db"
import { searchEnterpriseProducts } from "@/lib/enterprise/catalog"
import { loadSoldByForItems } from "@/lib/sellers/sold-by"
import { soldByAttribution } from "@/lib/shop/types"
import { displayBrand } from "@/lib/shop/supplier-blocklist"
import { buildNavTreeFromTaxonomy } from "@/lib/shop-nav"
import { ShopSidebar, type SidebarData } from "./shop-sidebar"
import { PlpToolbar } from "./plp-toolbar"
import { ProductCard } from "./product-card"
import { TrackViewItemList } from "../islands/track-view"
import { getUnifiedMarketTree, getCategorySidebar, toMarketGridItem, type MarketGridItem } from "@/lib/shop/market-data"
import { MarketPlpGrid } from "../market/MarketPlpGrid"
import { MarketToolbar } from "../market/MarketToolbar"
import { MarketUnifiedSidebar } from "../market/MarketUnifiedSidebar"
import { CategoryBranchSidebar } from "../market/CategoryBranchSidebar"
import { MarketFilters } from "../market/MarketFilters"

// ---------------------------------------------------------------------------
// Plp — the shared server-rendered Product Listing Page section used by
// /shop (all products), the primary-category template, the focused
// subcategory template, and the merchandising collections. One component,
// three page templates — no per-page duplicates.
//
//   [ sticky sidebar rail ]   [ count + sort ]
//   CATEGORIES (nav)          [ active chips ]
//   FILTERS  (checkboxes)     [ product grid ]
//                             [ pagination ]
// ---------------------------------------------------------------------------

export type PlpScope =
  | { kind: "all" }
  | { kind: "category"; node: NavCategory }
  | { kind: "merch"; merch: MerchKey; title: string; blurb: string }
  // SEARCH scope — /shop?q=… results (owner unification ticket 2026-10-28):
  // the relevance-ranked enterprise full-text search, rendered through the
  // SAME market-skin pipeline as every taxonomy scope (unified sidebar
  // disposition, MarketProductCard, toolbar/chips/pagination, quick-add).
  | { kind: "search"; q: string }
  // LIVE taxonomy scope — products resolve from the Supabase catalog
  // (products / product_nodes / taxonomy_nodes) instead of the legacy
  // mini-catalog. The sidebar tree is built from the LIVE taxonomy.
  | {
      kind: "taxonomy"
      title: string
      path: string
      nodeIds: string[]
      /** The resolved node itself (subtree root) — facet sections walk UP
       *  the ancestor chain from here (L3 → its L2 → …) per the owner's
       *  node_filters mapping. */
      rootId: string
    }

export async function Plp({
  scope,
  searchParams,
  perPage = 48,
  path,
  categoryFilter,
  fallbackImage,
  skin = "site",
  marketAnimal,
  scopeLabel,
}: {
  scope: PlpScope
  searchParams: Record<string, string | string[] | undefined>
  /** Page size — 48 per page (4 cols × 12 rows desktop) per owner spec,
   *  with the AA promo banner injected after row 6. "See More" loads the
   *  next page server-side. */
  perPage?: number
  /** The current shop route path (e.g. "/shop", "/shop/cat/food"), used to
   *  resolve page-specific facets from src/lib/shop/facets.ts. */
  path?: string
  /** Category names to filter products by. When provided, only products whose
   *  metadata category matches one of these names will appear in the grid.
   *  This is what makes the bedding page show ONLY bedding products. */
  categoryFilter?: string[]
  /** Category-page image shown on cards whose feed product has no photo —
   *  the category image is duplicated onto the ecommerce grid so nothing
   *  renders an empty placeholder. */
  fallbackImage?: string | null
  /** "site" (default — the legacy ShopSidebar rail + bordered cards) or
   *  "market" (Task 3: the marketplace design — taxonomy sidebar with
   *  parents first + facet rail + borderless market grid + PDP overlay).
   *  The DATA FLOW is identical for both skins: facets + products resolve
   *  server-side from the same URL searchParams. */
  skin?: "site" | "market"
  /** Animal display label ("Dog") for the market cards' kind eyebrow. */
  marketAnimal?: string | null
  /** Scope title for empty-state + search-bar copy ("Dog Supplies"). */
  scopeLabel?: string | null
}) {
  const isTax = scope.kind === "taxonomy"
  const scopeIds =
    scope.kind === "category" ? scope.node.rawIds : scope.kind === "merch" ? null : null

  const currentPath =
    path ||
    (isTax
      ? scope.path
      : scope.kind === "category"
        ? scope.node.path
        : scope.kind === "merch"
          ? `/shop/${scope.merch}`
          : "/shop")

  // Old taxonomy slugs → new canonical slugs (same map as taxonomy-pages.tsx).
  // Inline here so plp.tsx doesn't need a cross-import.
  const DEPT_ALIASES: Record<string, string> = {
    "dog/wellness": "dog/health-wellness",
    "dog/treats": "dog/treats-chews",
    "dog/chew-toys": "dog/toys",
    "dog/feeding-watering": "dog/bowls-feeding",
    "dog/grooming": "dog/grooming-bathing",
    "dog/grooming-essentials": "dog/grooming-bathing",
    "dog/travel": "dog/outdoor-travel-gear",
    "dog/beds-furniture": "dog/beds-bedding",
    "cat/feeding-watering": "cat/bowls-feeders",
    "cat/grooming": "cat/grooming-bathing",
    "cat/health": "cat/health-wellness",
  }

  // Context-aware nav tree — the sidebar's CATEGORIES section shows the
  // CHILDREN of wherever the visitor is (per the owner's pasted-content spec:
  // every page starts with "Categories" = the children of the current node,
  // then the filters below).
  //
  //   /shop            → all animals (Cat, Dog as top-level)
  //   /shop/cat        → cat's departments (Food, Toys, Beds...)
  //   /shop/cat/food   → food's subcategories (Broths, Dry Food, Wet Food...)
  //   /shop/cat/food/dry-cat-food → same subcategories (siblings, current highlighted)
  //
  // Categories are STATIC, HARDCODED route links per spec 29c — the nav
  // tree always comes from SHOP_NAV_TAXONOMY (the canonical hardcoded
  // tree), never from the DB. This ensures one-to-one mapping (29b) and
  // prevents the dynamic-rendering breakage that killed navigation.
  const fullTree = buildNavTreeFromTaxonomy() as unknown as NavCategory[]
  const pathSegments = currentPath.split("/").filter(Boolean)

  let navTree: NavCategory[]
  let currentNode: NavCategory | null = null
  let ancestors: SidebarData["ancestors"] = []

  if (pathSegments.length <= 1) {
    // /shop → all animals
    navTree = fullTree
  } else {
    const animalSlug = pathSegments[1] // "cat" or "dog"
    const animalNode = fullTree.find(n => n.key === animalSlug)
    if (!animalNode) {
      navTree = fullTree
    } else if (pathSegments.length === 2) {
      // /shop/cat → cat's departments
      navTree = [animalNode]
      currentNode = animalNode
    } else {
      // /shop/cat/food or deeper → find the department, show ONLY its subcategories
      const rawDeptSlug = pathSegments[2]
      const canonicalDeptSlug = DEPT_ALIASES[`${animalSlug}/${rawDeptSlug}`] || rawDeptSlug
      const deptNode = animalNode.children.find(c => c.key === `${animalSlug}/${canonicalDeptSlug}`)
      if (deptNode) {
        navTree = [deptNode]
        currentNode = deptNode
        ancestors = [{ displayName: animalNode.displayName, path: animalNode.path }]
      } else {
        navTree = [animalNode]
        currentNode = animalNode
      }
    }
  }

  const state = parseSearchParams(searchParams)

  let filterSections: SidebarData["filterSections"]
  let merchCollections: Awaited<ReturnType<typeof getMerchCollections>> = []
  let result: { items: Array<Record<string, unknown>>; total: number; page: number; pages: number }
  let gridItems: Array<Record<string, unknown>>

  // Market-skin sidebar trees, launched BEFORE either data branch (not
  // after the grid): branch resolution + unified tree depend only on
  // currentPath. The .catch fallbacks are the same ones the market
  // branch used when it awaited them late — a sidebar failure never
  // darkens the page. Site skin never creates this promise.
  const marketSidebarPromise =
    skin === "market"
      ? Promise.all([
          getCategorySidebar(currentPath).catch(() => null),
          getUnifiedMarketTree().catch(() => []),
        ])
      : null

  if (isTax) {
    // ---- LIVE catalog: facets + products straight from Supabase ----
    // SLICE 6 parallelism: the facet rows, the grid rows, and (market
    // skin) the sidebar trees are INDEPENDENT — none consumes another's
    // output (the grid filters on URL state only; the sidebar trees on
    // the path only). Previously the chain ran serially: facets awaited,
    // then the grid awaited, then (market skin) the sidebar awaited —
    // so a cold PLP paid facet latency + grid latency + sidebar latency
    // end to end. All promises are launched before the first await, so
    // the cold render pays max(latencies), not their sum. Error surface
    // is unchanged: a rejection in any leg still rejects the render
    // (Promise.all), exactly as the serial chain threw.
    const facetsPromise = getTaxFacets(scope.nodeIds)
    const dbSectionsPromise = getNodeFacetSections(scope.rootId)
    const taxPromise = queryTaxProducts({
      nodeIds: scope.nodeIds,
      sort: state.sort,
      page: state.page,
      perPage,
      filters: {
        minPrice: state.filters.minPrice,
        maxPrice: state.filters.maxPrice,
        priceBucket: state.filters.priceBucket ?? null,
        rating: state.filters.rating ?? null,
        availability: state.filters.availability,
        q: state.q,
        brands: state.facets?.brand,
        // Every URL facet key (attribute slugs come from the owner's
        // node_filters in Supabase) narrows the grid — no hardcoded list.
        facets: Object.fromEntries(
          Object.entries(state.facets ?? {}).filter(([k]) => k !== "brand" && k !== "availability"),
        ),
      },
    })
    const [facets, dbSections, tax] = await Promise.all([facetsPromise, dbSectionsPromise, taxPromise])
    filterSections = taxonomyFilterSections(facets, dbSections)
    result = tax
    gridItems = tax.items.map((t) => taxProductToCard(t, fallbackImage)) as unknown as Array<Record<string, unknown>>
  } else if (scope.kind === "search") {
    // ---- SEARCH branch (owner unification ticket 2026-10-28) ----
    // The same relevance-ranked full-text search the old /shop?q= page ran
    // (search_enterprise_products over commerce_catalog_items), now feeding
    // the EXACT market-skin pipeline — same MarketProductCard, same unified
    // sidebar disposition, same toolbar/chips/pagination/filter drawer and
    // the same working quick-add modal. Brands stay the search's facet
    // (owner: "keeping brands"). min/max arrive in CENTS from
    // parseSearchParams and convert to the DOLLAR bounds the search filter
    // compares. Unknown sort keys (newest/top-rated) fall back to the
    // search's relevance rank.
    const res = await searchEnterpriseProducts({
      q: scope.q,
      page: state.page,
      perPage,
      sort: state.sort,
      brands: state.facets?.brand,
      minPrice: state.filters.minPrice != null ? state.filters.minPrice / 100 : undefined,
      maxPrice: state.filters.maxPrice != null ? state.filters.maxPrice / 100 : undefined,
    })
    const soldByMap = await loadSoldByForItems(res.items.map((p) => p.id))
    filterSections =
      res.brands.length > 0
        ? [
            {
              kind: "check",
              key: "brand",
              label: "Brand",
              options: res.brands.map((b) => ({ value: b.name, label: b.name, count: b.count })),
              searchable: true,
              collapsible: true,
              defaultVisible: 8,
            },
          ]
        : []
    result = res as unknown as { items: Array<Record<string, unknown>>; total: number; page: number; pages: number }
    // Card mapping mirrors taxProductToCard exactly (the same object the
    // taxonomy scopes hand toMarketGridItem), so the cards render with the
    // same seller line, rating row, sale/compare pricing and quick-add.
    // OWNER FIX 2026-10-29 — BRAND NAMES: the legacy search cards showed
    // each product's brand on the card; the unified grid dropped it. The
    // brand rides the card's eyebrow again (brandEyebrow override on
    // toMarketGridItem), supplier names filtered out per R5 (supplier
    // names never appear in public UI).
    gridItems = res.items.map((p) => {
      const s = soldByMap.get(p.id)
      return {
        id: p.id,
        name: p.name,
        slug: p.slug,
        price: formatCents(p.priceCents ?? 0),
        priceCents: p.priceCents,
        basePriceCents: p.priceCents,
        compareAtPriceCents: p.compareAtPriceCents,
        image: p.image ?? fallbackImage ?? null,
        alt: p.name,
        category: null,
        brandEyebrow: displayBrand(p.brand),
        shortDescription: p.shortDescription,
        isOnSale: p.isOnSale,
        isNew: p.isNew,
        isBestseller: p.isBestseller,
        inStock: p.inStock,
        rating: { avg: p.ratingAvg ?? 0, count: p.ratingCount },
        soldBy: s ?? soldByAttribution([]),
      } as unknown as Record<string, unknown>
    })
  } else {
    // Legacy branch: merch collections, filter sections, and the grid
    // query are likewise independent (scope/path/URL state only), so
    // they launch together instead of merch+sections → grid serially.
    const merchPromise = getMerchCollections()
    const sectionsPromise = getFilterSections(scopeIds, currentPath)
    const legacyPromise = queryProducts({
      scopeIds,
      merch: scope.kind === "merch" ? scope.merch : null,
      filters: state.filters,
      sort: state.sort,
      page: state.page,
      perPage,
      categoryFilter,
    })
    const [merch, sections, legacy] = await Promise.all([merchPromise, sectionsPromise, legacyPromise])
    filterSections = sections
    result = legacy as unknown as { items: Array<Record<string, unknown>>; total: number; page: number; pages: number }
    // Legacy items carry `stock` (null = untracked). Derive the card's
    // inStock with the same rule the legacy catalog's own facet counts
    // use (stock == null || stock > 0), so a card's Sold Out state
    // always agrees with the sidebar's availability counts.
    gridItems = (legacy.items as unknown as Array<Record<string, unknown>>).map((p) => ({
      ...p,
      inStock: p.stock == null || Number(p.stock) > 0,
    }))
    merchCollections = merch
  }

  // Applied URL state for the rail + chips (kept as display strings).
  // Banner pick comes from THIS page's listings so the CTA always routes
  // to a product the visitor is already shopping.
  const bannerItem = pickBannerItem(gridItems)
  const one = (k: string) => (typeof searchParams[k] === "string" ? (searchParams[k] as string) : null)
  const applied: SidebarData["applied"] = {
    minPrice: one("minPrice") || "",
    maxPrice: one("maxPrice") || "",
    priceBucket: one("priceBucket"),
    rating: one("rating"),
    availability: one("availability")?.split(",").filter(Boolean) || [],
    facets: state.facets || {},
    q: state.q || "",
  }

  const sidebar: SidebarData = {
    categories: navTree,
    merch: merchCollections,
    ancestors,
    current: currentNode,
    currentMerch: scope.kind === "merch" ? scope.merch : null,
    filterSections,
    applied,
  }

  const basePath = currentPath

  // GA4 view_item_list — the server knows the exact rendered list, so it
  // hands the page's items to a null-rendering tracking island.
  const listId = isTax ? `taxonomy-${scope.path}` : scope.kind === "search" ? `search-${scope.q}` : scope.kind === "category" ? `category-${scope.node.path}` : scope.kind === "merch" ? `merch-${scope.merch}` : "shop-all"
  const listName = isTax ? scope.title : scope.kind === "search" ? `Search results for "${scope.q}"` : scope.kind === "category" ? scope.node.displayName : scope.kind === "merch" ? scope.title || scope.merch : "All Products"
  const analyticsItems = gridItems.map((p) => ({
    item_id: String(p.id),
    item_name: String(p.name),
    item_category: (p.category as string | null) ?? undefined,
    price: p.priceCents != null ? Number(p.priceCents) / 100 : undefined,
  }))

  // =========================================================================
  // MARKET SKIN (Task 3) — the marketplace design for every category page.
  // Same server data flow as the site skin (facets + products + pagination
  // all resolve from searchParams above); the RENDERING is the market grid:
  // taxonomy sidebar (parents first, current category active/expanded) +
  // facet rail + borderless market cards + PDP quick-look overlay. Filters
  // carry forward through the exact same URL params.
  // =========================================================================
  if (skin === "market") {
    // The category rail (owner directives 2026-10-21 + 2026-10-23): a
    // category/species page shows ITS OWN BRANCH — the current category at
    // the top level with its children under it (getCategorySidebar +
    // CategoryBranchSidebar) — so a shopper deep in the grid never scrolls
    // back to the circle strip. getCategorySidebar returns data ONLY for a
    // fully-resolved canonical live category path; the /shop landing, merch
    // collections and every non-category path return null and keep the
    // UNIFIED 7-category tree (MarketUnifiedSidebar, same tree as the Pet
    // Education blog), whose current-page trail starts expanded with the
    // active row accented. A branch-resolver failure falls back to the
    // unified tree too — a sidebar failure never darkens the page.
    // Sidebar trees were launched up top, alongside the grid — this
    // await only collects them (slice 6 parallelism). The fallbacks
    // below (branch → unified tree) are unchanged.
    const [branchSidebar, unifiedTree] = marketSidebarPromise
      ? await marketSidebarPromise
      : [null, [] as Awaited<ReturnType<typeof getUnifiedMarketTree>>]

    const marketItems: MarketGridItem[] = gridItems.map((p) =>
      toMarketGridItem(p as Parameters<typeof toMarketGridItem>[0], {
        animalLabel: marketAnimal ?? null,
        fallbackImage,
      }),
    )

    const hasApplied =
      !!applied.priceBucket ||
      !!applied.minPrice ||
      !!applied.maxPrice ||
      !!applied.rating ||
      applied.availability.length > 0 ||
      !!applied.q ||
      Object.values(applied.facets).some((vs) => vs.length > 0)

    const chipsRow = hasApplied ? (
      <div key="chips" className="market-chips" aria-label="Active filters">
        {applied.q && (
          <FilterChip skin="market" label={`"${applied.q}"`} params={["q"]} basePath={basePath} searchParams={searchParams} />
        )}
        {applied.priceBucket && (
          <FilterChip skin="market" label={bucketLabel(applied.priceBucket)} params={["priceBucket"]} basePath={basePath} searchParams={searchParams} />
        )}
        {!applied.priceBucket && (applied.minPrice || applied.maxPrice) && (
          <FilterChip
            skin="market"
            label={`$${applied.minPrice || "0"} – ${applied.maxPrice || "∞"}`}
            params={["minPrice", "maxPrice"]}
            basePath={basePath}
            searchParams={searchParams}
          />
        )}
        {applied.rating && (
          <FilterChip skin="market" label={`${applied.rating}★ & up`} params={["rating"]} basePath={basePath} searchParams={searchParams} />
        )}
        {applied.availability.map((a) => (
          <FilterChip
            skin="market"
            key={a}
            label={a === "in-stock" ? "In Stock" : "Out of Stock"}
            params={["availability"]}
            basePath={basePath}
            searchParams={searchParams}
          />
        ))}
        {Object.entries(applied.facets).flatMap(([key, values]) =>
          values.map((v) => (
            <FilterChip
              skin="market"
              key={`${key}-${v}`}
              label={facetLabel(key, v)}
              params={[key]}
              basePath={basePath}
              searchParams={searchParams}
              multiValue={v}
            />
          )),
        )}
        <Link href={basePath} className="market-chips-clear">
          Clear all
        </Link>
      </div>
    ) : null

    const paginationRow =
      result.pages > 1 ? (
        <MarketPagination
          key="pagination"
          basePath={basePath}
          searchParams={searchParams}
          page={result.page}
          pages={result.pages}
          total={result.total}
        />
      ) : null

    return (
      <MarketPlpGrid
        items={marketItems}
        scopeLabel={scopeLabel ?? (isTax ? scope.title : listName)}
        sidebar={
          scope.kind === "search" ? (
            // SEARCH RAIL = BRANDS (owner ticket 2026-10-29: "What is
            // supposed to appear in the sidebar? The goddamn brands.").
            // A shopper who just searched knows where they are — the full
            // taxonomy tree is noise. The rail renders the search's own
            // brand facet (counts, type-to-filter, show-all) with the same
            // instant-apply commit logic as the category rail: every check
            // pushes ?q=…&brand=… and the server re-resolves the grid.
            filterSections.length > 0 ? (
              <MarketFilters key="search-brands" sections={filterSections} applied={applied} hideHeader />
            ) : null
          ) : branchSidebar ? (
            <CategoryBranchSidebar key="sidebar" data={branchSidebar} />
          ) : (
            <MarketUnifiedSidebar key="sidebar" nodes={unifiedTree} currentPath={currentPath} />
          )
        }
        sidebarTitle={scope.kind === "search" ? "Brands" : undefined}
        filterSections={filterSections}
        applied={applied}
        toolbar={<MarketToolbar key="toolbar" total={result.total} shown={result.items.length} sort={state.sort} />}
        chips={chipsRow}
        pagination={paginationRow}
      >
        <TrackViewItemList key="view-item-list" listId={listId} listName={listName} items={analyticsItems} />
      </MarketPlpGrid>
    )
  }

  return (
    <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[280px_1fr]">
      {/* Desktop rail — sticky AND internally scrollable. Sticky alone made
          the bottom of a tall rail unreachable (the + expanders sat below
          the viewport with no way to reach them). max-height + its own
          scrollbar keeps the rail visible while every section, expander and
          plus button stays on screen and clickable. */}
      <aside className="shop-rail-scroll hidden w-[280px] shrink-0 self-start lg:sticky lg:top-6 lg:block lg:max-h-[calc(100vh-1.5rem)] lg:overflow-y-auto lg:pr-2">
        <div className="bg-white">
          <ShopSidebar key={JSON.stringify(applied)} data={sidebar} />
        </div>
      </aside>

      <div className="min-w-0">
        {/* Section heading for the results grid — card titles are H3 and
            need an H2 parent (heading contract, 2026-10-23 SEO pass). */}
        <h2 className="mb-4 text-[10.5px] font-bold uppercase tracking-[0.2em] text-ink">{listName === "All Products" ? "All products" : `${listName} products`}</h2>
        <TrackViewItemList key="view-item-list" listId={listId} listName={listName} items={analyticsItems} />
        <PlpToolbar total={result.total} shown={result.items.length} sort={state.sort} sidebar={sidebar} />

        {/* Active filter chips — individually removable, server-rendered */}
        {(applied.priceBucket || applied.minPrice || applied.maxPrice || applied.rating || applied.availability.length > 0 || applied.q || Object.values(applied.facets).some((vs) => vs.length > 0)) && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-[14px] font-semibold text-ink-soft">Active:</span>
            {applied.q && (
              <FilterChip label={`"${applied.q}"`} params={["q"]} basePath={basePath} searchParams={searchParams} />
            )}
            {applied.priceBucket && (
              <FilterChip label={bucketLabel(applied.priceBucket)} params={["priceBucket"]} basePath={basePath} searchParams={searchParams} />
            )}
            {!applied.priceBucket && (applied.minPrice || applied.maxPrice) && (
              <FilterChip
                label={`$${applied.minPrice || "0"} – ${applied.maxPrice || "∞"}`}
                params={["minPrice", "maxPrice"]}
                basePath={basePath}
                searchParams={searchParams}
              />
            )}
            {applied.rating && (
              <FilterChip label={`${applied.rating}★ & up`} params={["rating"]} basePath={basePath} searchParams={searchParams} />
            )}
            {applied.availability.map((a) => (
              <FilterChip
                key={a}
                label={a === "in-stock" ? "In Stock" : "Out of Stock"}
                params={["availability"]}
                basePath={basePath}
                searchParams={searchParams}
              />
            ))}
            {Object.entries(applied.facets).flatMap(([key, values]) =>
              values.map((v) => (
                <FilterChip
                  key={`${key}-${v}`}
                  label={facetLabel(key, v)}
                  params={[key]}
                  basePath={basePath}
                  searchParams={searchParams}
                  multiValue={v}
                />
              )),
            )}
            <Link
              href={basePath}
              className="ml-1 text-[14px] font-semibold text-[#0A0A0A] underline decoration-[#F05A24] decoration-2 underline-offset-4"
            >
              Clear all
            </Link>
          </div>
        )}

        {/* Product grid — 48/page (4 cols × 12 rows desktop per owner spec).
            The AA promo banner injects after row 6 (24 cards) and routes to
            a product with a GET THIS NOW CTA. */}
        {gridItems.length > 0 ? (
          <>
            <div className="mt-7 grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-3 xl:grid-cols-4">
              {gridItems.slice(0, BANNER_AFTER).map((p, i) => (
                <ProductCard key={String(p.id)} product={p as never} priority={i < 4 && state.page === 1} />
              ))}
            </div>
            {gridItems.length > BANNER_AFTER && bannerItem != null && (
              <PromoBanner product={bannerItem} />
            )}
            {gridItems.length > BANNER_AFTER && (
              <div className="mt-7 grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-3 xl:grid-cols-4">
                {gridItems.slice(BANNER_AFTER).map((p) => (
                  <ProductCard key={String(p.id)} product={p as never} />
                ))}
              </div>
            )}
          </>
        ) : (
          <EmptyState
            basePath={basePath}
            hasFilters={
              result.total === 0 &&
              !!(applied.priceBucket || applied.minPrice || applied.maxPrice || applied.rating || applied.availability.length > 0 || applied.q || Object.values(applied.facets).some((vs) => vs.length > 0))
            }
          />
        )}

        {/* Pagination — 10 per page with a See More control (per spec).
            Server-rendered links; no numbered grid. */}
        {result.pages > 1 && (
          <nav aria-label="Pagination" className="mt-10 flex flex-wrap items-center justify-center gap-4">
            {result.page > 1 && (
              <PageLink basePath={basePath} searchParams={searchParams} page={result.page - 1} label="Previous page">
                <span className="inline-flex items-center gap-1.5">
                  <ChevronLeft className="h-3.5 w-3.5" strokeWidth={2} /> Previous
                </span>
              </PageLink>
            )}
            <span className="text-[13px] font-semibold tracking-[0.08em] text-ink-soft uppercase">
              Page {result.page} of {result.pages} — {result.total} products
            </span>
            {result.page < result.pages && (
              <PageLink
                basePath={basePath}
                searchParams={searchParams}
                page={result.page + 1}
                label={`See more products (page ${result.page + 1} of ${result.pages})`}
                primary
              >
                <span className="inline-flex items-center gap-1.5">
                  See More <ChevronRight className="h-3.5 w-3.5" strokeWidth={2} />
                </span>
              </PageLink>
            )}
          </nav>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

/** Map a LIVE-catalog product (taxonomy-db) to the ProductCard contract.
 *  Products without feed media inherit the category-page image. */
function taxProductToCard(p: TaxProduct, fallbackImage?: string | null) {
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    price: formatCents(p.priceCents ?? 0),
    priceCents: p.priceCents,
    basePriceCents: p.priceCents,
    compareAtPriceCents: p.compareAtPriceCents,
    image: p.image ?? fallbackImage ?? null,
    alt: p.name,
    // The product's ASSIGNED taxonomy category (loader-resolved from
    // commerce_catalog_item_taxonomy). This used to pass the BRAND
    // through as the category, so every card's category eyebrow was the
    // brand's own name. Null = unassigned (unclassified) — the card
    // renders no eyebrow rather than a substituted one.
    category: p.category ?? null,
    shortDescription: p.shortDescription,
    isOnSale: p.isOnSale,
    isNew: p.isNew,
    isBestseller: p.isBestseller,
    inStock: p.inStock,
    rating: { avg: p.ratingAvg ?? 0, count: p.ratingCount },
    soldBy: p.soldBy,
  }
}

/** AA promo banner injects after this many cards — row 6 on the 4-col grid. */
const BANNER_AFTER = 24

/** Pick the banner's featured product from the page's own listings:
 *  best-seller first, then sale item, then anything with an image. */
function pickBannerItem(items: Array<Record<string, unknown>>): Record<string, unknown> | null {
  if (items.length === 0) return null
  const byFlag = (flag: string) => items.find((p) => p[flag] === true)
  return (
    byFlag("isBestseller") ||
    byFlag("isOnSale") ||
    items.find((p) => p.image != null) ||
    items[0]
  )
}

/** Full-width AA promo banner — routes to the featured product's PDP with a
 *  high-contrast GET THIS NOW CTA (owner spec: banner between grid rows). */
function PromoBanner({
  product,
}: {
  product: Record<string, unknown>
}) {
  const href = `/products/${String(product.slug ?? "")}`
  const image = product.image as string | null | undefined
  const price = typeof product.price === "string" ? product.price : null
  const compareAt =
    product.compareAtPriceCents != null && product.priceCents != null && (product.isOnSale as boolean)
      ? `$${((product.compareAtPriceCents as number) / 100).toFixed(2)}`
      : null

  return (
    <section
      aria-label="Featured deal"
      className="mt-10 flex flex-col overflow-hidden border border-[#171916] bg-[#171916] sm:flex-row sm:items-stretch"
    >
      <div className="relative h-44 w-full shrink-0 bg-[#171916]/60 sm:h-auto sm:w-56 lg:w-72">
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={image}
            alt={String(product.name ?? "Featured product")}
            className="h-full w-full object-cover"
            loading="lazy"
          />
        ) : null}
        <span className="absolute left-4 top-4 bg-[#F05A24] px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-[0.14em] text-white">
          AA Pick
        </span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col items-start justify-center gap-2 px-6 py-6 sm:px-8">
        <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-[#F05A24]">
          {String(product.category ?? "Unclassified")}
        </p>
        <p className="text-[22px] font-extrabold leading-[1.15] text-[#F05A24] lg:text-[26px]">
          {String(product.name ?? "")}
        </p>
        <p className="flex items-baseline gap-2.5">
          {price && <span className="text-[20px] font-extrabold text-white">{price}</span>}
          {compareAt && <span className="text-[14px] font-semibold text-white/60 line-through">{compareAt}</span>}
        </p>
        <Link
          href={href}
          className="mt-2 inline-flex items-center gap-2 border border-[#F05A24] bg-transparent px-6 py-3 text-[14px] font-extrabold uppercase tracking-[0.1em] text-[#F05A24] transition-colors hover:bg-[#F05A24] hover:text-white"
        >
          Get This Now
          <ChevronRight className="h-4 w-4" strokeWidth={3} aria-hidden="true" />
        </Link>
      </div>
    </section>
  )
}

/** Sidebar filter sections: the owner's DB-driven per-node facets FIRST
 *  (node_filters → attributes → node_filter_values — Material, Color,
 *  Flavor, … whatever that node maps to), then the live-computed
 *  Brand / Price / Rating / Availability sections after. */
function taxonomyFilterSections(
  f: Awaited<ReturnType<typeof getTaxFacets>>,
  dbSections: Awaited<ReturnType<typeof getNodeFacetSections>>,
): SidebarData["filterSections"] {
  const sections: SidebarData["filterSections"] = []
  for (const s of dbSections) {
    sections.push({
      kind: "check",
      key: s.key,
      label: s.label,
      options: s.options.map((o) => ({ value: o.value, label: o.label, count: 0 })),
      searchable: s.searchable,
      collapsible: s.collapsible,
      defaultVisible: s.defaultVisible,
    })
  }
  if (f.priceBuckets.length > 0) {
    sections.push({ kind: "price", label: "Price Range", buckets: f.priceBuckets })
  }
  if (f.ratingRows.length > 0) {
    sections.push({ kind: "rating", label: "Rating", rows: f.ratingRows })
  }
  const availability: { value: string; label: string; count: number }[] = []
  if (f.inStock > 0) availability.push({ value: "in-stock", label: "In Stock", count: f.inStock })
  if (f.outStock > 0) availability.push({ value: "out-of-stock", label: "Out of Stock", count: f.outStock })
  if (availability.length > 0) {
    sections.push({ kind: "check", key: "availability", label: "Availability", options: availability, defaultVisible: 99 })
  }
  if (f.brands.length > 0) {
    sections.push({
      kind: "check",
      key: "brand",
      label: "Brand",
      options: f.brands.map((b) => ({ value: b.name, label: b.name, count: b.count })),
      searchable: true,
      collapsible: true,
      defaultVisible: 8,
    })
  }
  return sections
}

function bucketLabel(bucket: string): string {
  if (bucket === "under-10") return "Under $10"
  if (bucket === "10-25") return "$10 to $25"
  if (bucket === "25-50") return "$25 to $50"
  if (bucket === "50-100") return "$50 to $100"
  if (bucket === "over-100") return "Over $100"
  if (bucket === "under-25") return "Under $25"
  if (bucket === "over-50") return "Over $50"
  return bucket
}

/** Look up the customer-facing label for a single selected facet value. */
function facetLabel(facetKey: string, value: string): string {
  // Pull the canonical facet definition from src/lib/shop/facets.ts lazily —
  // this is a server-rendered module so the import cost is at module load.
  // We avoid a static import here to keep the chips rendering tree-shakeable.
  const FACET_LABELS: Record<string, Record<string, string>> = {
    brand: { "all-about-pawz": "All About Pawz", "pawz-signature": "Pawz Signature", "pawz-pro": "Pawz Pro" },
    // For other facets, fall back to a humanized version of the value.
  }
  const map = FACET_LABELS[facetKey]
  if (map && map[value]) return map[value]
  // Humanize "dry-food" → "Dry Food", "extra-small-breed" → "Extra Small Breed"
  return value
    .split("-")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ")
}

/** A removable filter chip — link to the same path minus the given params.
 *  When `multiValue` is set, only that specific value is removed from the
 *  comma-separated list (preserving any other values for the same key).
 *  skin="market" swaps the pill styling to the marketplace look (bordered
 *  chip + ×) — the href logic is identical. */
function FilterChip({
  label,
  params,
  basePath,
  searchParams,
  multiValue,
  skin = "site",
}: {
  label: string
  params: string[]
  basePath: string
  searchParams: Record<string, string | string[] | undefined>
  /** When set, the chip represents a single value within a multi-value
   *  param (e.g. one brand from ?brand=a,b,c). The chip removes only this
   *  value, not the whole key. */
  multiValue?: string
  skin?: "site" | "market"
}) {
  const next = new URLSearchParams()
  for (const [k, v] of Object.entries(searchParams)) {
    if (typeof v !== "string" || !v) continue
    if (params.includes(k)) {
      if (multiValue) {
        // Remove just this value from the comma-separated list.
        const remaining = v
          .split(",")
          .map((s) => s.trim())
          .filter((s) => s && s !== multiValue)
        if (remaining.length > 0) next.set(k, remaining.join(","))
      }
      // Otherwise: drop the whole key.
    } else {
      next.set(k, v)
    }
  }
  const qs = next.toString()
  return (
    <Link
      href={qs ? `${basePath}?${qs}` : basePath}
      className={
        skin === "market"
          ? "market-chip"
          : "inline-flex items-center gap-2 border border-ink/15 bg-white px-3 py-1.5 text-[14px] font-semibold text-ink transition-colors hover:border-[#F05A24]"
      }
      aria-label={`Remove filter ${label}`}
    >
      {label}
      <X className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
    </Link>
  )
}

/** Market pagination (Task 3) — mono, bordered, prev/next + page numbers.
 *  Same URL-param construction as the site PageLink (every other searchParam
 *  preserved; page set only when > 1). */
function MarketPagination({
  basePath,
  searchParams,
  page,
  pages,
  total,
}: {
  basePath: string
  searchParams: Record<string, string | string[] | undefined>
  page: number
  pages: number
  total: number
}) {
  const hrefFor = (target: number) => {
    const next = new URLSearchParams()
    for (const [k, v] of Object.entries(searchParams)) {
      if (typeof v === "string" && v && k !== "page") next.set(k, v)
    }
    if (target > 1) next.set("page", String(target))
    const qs = next.toString()
    return qs ? `${basePath}?${qs}` : basePath
  }

  // Numbered window: all pages when few, otherwise a sliding window of 7.
  const pageNumbers: number[] = []
  if (pages <= 9) {
    for (let p = 1; p <= pages; p++) pageNumbers.push(p)
  } else {
    const start = Math.max(1, Math.min(page - 3, pages - 6))
    for (let p = start; p <= start + 6; p++) pageNumbers.push(p)
  }

  return (
    <nav className="market-pagination" aria-label="Pagination">
      {page > 1 ? (
        <Link href={hrefFor(page - 1)} className="market-page-link" aria-label="Previous page">
          <span className="inline-flex items-center gap-1.5">
            <ChevronLeft className="h-3.5 w-3.5" strokeWidth={2} /> Prev
          </span>
        </Link>
      ) : (
        <span className="market-page-link disabled" aria-disabled="true">
          <span className="inline-flex items-center gap-1.5">
            <ChevronLeft className="h-3.5 w-3.5" strokeWidth={2} /> Prev
          </span>
        </span>
      )}
      {pageNumbers.map((p) => (
        <Link
          key={p}
          href={hrefFor(p)}
          className={`market-page-link ${p === page ? "active" : ""}`}
          aria-current={p === page ? "page" : undefined}
          aria-label={`Page ${p}`}
        >
          {p}
        </Link>
      ))}
      {page < pages ? (
        <Link href={hrefFor(page + 1)} className="market-page-link" aria-label="Next page">
          <span className="inline-flex items-center gap-1.5">
            Next <ChevronRight className="h-3.5 w-3.5" strokeWidth={2} />
          </span>
        </Link>
      ) : (
        <span className="market-page-link disabled" aria-disabled="true">
          <span className="inline-flex items-center gap-1.5">
            Next <ChevronRight className="h-3.5 w-3.5" strokeWidth={2} />
          </span>
        </span>
      )}
      <span className="market-pagination-total">
        {total} product{total === 1 ? "" : "s"}
      </span>
    </nav>
  )
}

function PageLink({
  basePath,
  searchParams,
  page,
  label,
  active,
  primary,
  children,
}: {
  basePath: string
  searchParams: Record<string, string | string[] | undefined>
  page: number
  label: string
  active?: boolean
  primary?: boolean
  children: React.ReactNode
}) {
  const next = new URLSearchParams()
  for (const [k, v] of Object.entries(searchParams)) {
    if (typeof v === "string" && v && k !== "page") next.set(k, v)
  }
  if (page > 1) next.set("page", String(page))
  const qs = next.toString()
  return (
    <Link
      href={qs ? `${basePath}?${qs}` : basePath}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      className={`inline-flex h-11 min-h-11 items-center justify-center px-5 text-[14px] font-bold tracking-[0.06em] uppercase transition-colors ${
        primary
          ? "bg-white text-brand-teal border border-border hover:border-brand-teal/60 hover:bg-brand-teal/5"
          : active
            ? "bg-white text-brand-teal border border-border"
            : "border border-ink/15 bg-white text-ink hover:border-[#F05A24]"
      }`}
    >
      {children}
    </Link>
  )
}

function EmptyState({
  basePath,
  hasFilters,
}: {
  basePath: string
  hasFilters: boolean
}) {
  return (
    <div className="mt-7 flex flex-col items-center border border-ink/10 bg-white-deep/40 px-6 py-14 text-center">
      <PawPrint className="h-8 w-8 text-[#0A0A0A]/50" strokeWidth={1.2} aria-hidden="true" />
      <p className="mt-4 text-[17px] font-semibold text-ink">
        {hasFilters ? "No products match these filters." : "No products here yet."}
      </p>
      <p className="mt-1.5 max-w-sm text-[15px] leading-relaxed text-ink-soft">
        {hasFilters
          ? "Try removing a filter or exploring related categories."
          : "New arrivals land regularly — check back soon or browse the collection."}
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {hasFilters && (
          <Link href={basePath} className="inline-flex min-h-11 items-center justify-center rounded-md border border-border bg-white px-5 text-[14px] font-bold tracking-[0.06em] text-brand-teal uppercase transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5">
            CLEAR ALL FILTERS
          </Link>
        )}
        <Link href="/shop" className={hasFilters ? "btn-ghost min-h-11 text-[14px]" : "inline-flex min-h-11 items-center justify-center rounded-md border border-border bg-white px-5 text-[14px] font-bold tracking-[0.06em] text-brand-teal uppercase transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5"}>
          {hasFilters ? "VIEW ALL PRODUCTS" : "BROWSE THE COLLECTION"}
        </Link>
      </div>
    </div>
  )
}
