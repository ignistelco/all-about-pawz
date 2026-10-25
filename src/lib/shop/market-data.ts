import "server-only"
// ---------------------------------------------------------------------------
// market-data — the LIVE catalog data behind the /shop marketplace landing
// (Task 2, 2026-10-20). Two exports:
//
//   getMarketPool()      — the product pool the grid renders: best-sellers
//                          per animal department (dog/cat/bird/reptile/
//                          small-animal/fish) PLUS best-sellers from the top
//                          2 dog/cat groups so items carry {animal, group,
//                          intents} labels for the intent-category sidebar.
//   getMarketTaxonomy()  — the sidebar/shortcut tree: live animals first
//                          (their LIVE groups/subs with real /shop/...
//                          hrefs), then Aquatics/Farm & Ranch (not in the
//                          live tree — static subs that filter client-side),
//                          then the 7 owner intent categories.
//
// Every query is TTL-cached by the data layer (queryEnterpriseTaxProducts
// caches 5min; the tree 5min). HONEST-FAILURE CONTRACT (Class-A fix,
// 2026-10-23): a failed read is NEVER converted into an empty pool/tree/
// resolution here. The taxonomy layer serves its own last-good tree/index
// before throwing, and the shared-cache wrappers below refuse to cache a
// zero fill — so a failure with no last-good propagates to the caller as
// an error. The only fail-soft legs left are the two bulk ENRICHMENT reads
// (sold-by attribution and media), whose receivers already log-and-degrade
// internally and whose per-item fallbacks are real: the house shop name
// and the item's own primary image.
// ---------------------------------------------------------------------------

import { getTaxonomyTree, resolveTaxPath, getTaxFacets, DEPT_TWINS } from "@/lib/shop/taxonomy-db"
import { unstable_cache } from "next/cache"
import { canonicalGroups } from "@/lib/shop/nav-groups"
import { queryEnterpriseTaxProducts, type EntGridItem } from "@/lib/enterprise/catalog"
import { loadSoldByForItems } from "@/lib/sellers/sold-by"
import { soldByAttribution } from "@/lib/shop/types"
import { pgQuery } from "@/lib/pg"

// ------------------------------ types --------------------------------------

export type MarketProduct = {
  id: string
  slug: string
  name: string
  /** Card eyebrow — "DOG · Brand" (supplier names never shown). */
  kind: string
  /** "Dog" | "Cat" | "Bird" | "Reptiles" | "Small Animal" | "Fish". */
  animal: string
  /** Live taxonomy group name when the item came from a group query
   *  (e.g. "Dog Treats"); null for animal-level picks. */
  group: string | null
  /** REAL /shop/{animal}/{group} href when the item came from a live group
   *  query (feeds the PDP breadcrumbs' category crumb); null otherwise. */
  groupHref: string | null
  /** Mapped owner intent labels ("Food & Treats", …) for cross-animal
   *  intent filtering; empty when no live group is known. */
  intents: string[]
  priceCents: number
  compareAtPriceCents: number | null
  image: string | null
  /** ALL images on the listing (primary first) — the card's horizontal
   *  scroll-snap swipe strip renders one <img> per entry; single-image
   *  items render one image and no dots. Only REAL commerce_product_media
   *  rows — never fabricated. */
  images: { url: string; alt: string | null }[]
  alt: string
  badge: string | null
  ratingAvg: number | null
  ratingCount: number
  description: string | null
  inStock: boolean
  /** REAL seller attribution (house shop "Pawz Shop" by default). */
  sellerName: string
  sellerHref: string | null
}

export type MarketSideSub = {
  label: string
  /** Real /shop/{animal}/{group}/{sub} href when a live node exists;
   *  null → filters the grid client-side by name match. */
  href: string | null
  live: boolean
  productCount?: number
}

export type MarketSideNode = {
  key: string
  label: string
  /** Icon key resolved by the client's ICON_PATHS map. */
  icon: string
  /** Parent filter behavior — an exact animal label, a text-match keyword
   *  list, or a live department href (navigates). */
  animalLabel: string | null
  keywords: string[]
  /** Live department href when the node is a live animal (e.g. /shop/dog). */
  href: string | null
  live: boolean
  productCount?: number
  subs: MarketSideSub[]
}

export type MarketTaxonomy = {
  nodes: MarketSideNode[]
}

/**
 * The serializable item shape the market product grid + PDP overlay render.
 * Superset-compatible with {@link MarketProduct} (the /shop landing pool) —
 * the category pages' Plp maps its TaxProduct/legacy rows into this shape
 * server-side via {@link toMarketGridItem}.
 */
export type MarketGridItem = {
  id: string
  slug: string
  name: string
  /** Card eyebrow — "DOG · Brand" (supplier names never shown). */
  kind: string
  priceCents: number | null
  compareAtPriceCents: number | null
  image: string | null
  /** ALL images on the listing (primary first) — feeds the shared card's
   *  swipe strip + gallery dots. Absent/empty = single-image card (the
   *  primary `image` only). Real media rows only, never fabricated. */
  images?: { url: string; alt: string | null }[]
  alt: string
  badge: string | null
  ratingAvg: number | null
  ratingCount: number
  description: string | null
  inStock: boolean
  /** REAL seller attribution (house shop "Pawz Shop" by default). */
  sellerName: string
  sellerHref: string | null
  /** Animal department label ("Dog", "Cat", …) when the surface knows it —
   *  feeds the PDP overlay's breadcrumb trail. Optional: surfaces without
   *  an animal context (search results) simply omit it. */
  animal?: string | null
  /** Live taxonomy group name (e.g. "Dog Treats") + its REAL category href
   *  when the surface resolved one — the PDP breadcrumb [Category] crumb. */
  group?: string | null
  groupHref?: string | null
}

// ---------------------------- constants ------------------------------------

const ANIMAL_SCOPE: { slug: string; label: string; per: number }[] = [
  { slug: "dog", label: "Dog", per: 10 },
  { slug: "cat", label: "Cat", per: 10 },
  { slug: "bird", label: "Bird", per: 6 },
  { slug: "reptile", label: "Reptiles", per: 6 },
  { slug: "small-pet", label: "Small Animal", per: 6 },
  { slug: "fish", label: "Fish", per: 4 },
]

/** Owner's intent categories (the "search by user intent" list) with the
 *  comp's static subs — these filter the grid client-side. */
const INTENT_NODES: MarketSideNode[] = [
  {
    key: "Outdoor",
    label: "Outdoor & Travel",
    icon: "travel",
    animalLabel: null,
    keywords: ["outdoor", "travel", "leash", "carrier", "harness", "collar"],
    href: null,
    live: false,
    subs: [
      { label: "Carriers & Travel", href: null, live: false },
      { label: "Leashes & Harnesses", href: null, live: false },
      { label: "Outdoor Gear", href: null, live: false },
    ],
  },
  {
    key: "Health",
    label: "Pet Care & Health",
    icon: "health",
    animalLabel: null,
    keywords: ["health", "wellness", "care", "flea", "tick", "supplement", "vitamin"],
    href: null,
    live: false,
    subs: [
      { label: "Wellness", href: null, live: false },
      { label: "Dental Care", href: null, live: false },
      { label: "Supplements", href: null, live: false },
      { label: "First Aid", href: null, live: false },
    ],
  },
  {
    key: "Toys",
    label: "Toys & Training",
    icon: "training",
    animalLabel: null,
    keywords: ["toy", "toys", "training", "enrichment", "play"],
    href: null,
    live: false,
    subs: [
      { label: "Toys", href: null, live: false },
      { label: "Training Tools", href: null, live: false },
      { label: "Enrichment", href: null, live: false },
    ],
  },
  {
    key: "Grooming",
    label: "Grooming & Hygiene",
    icon: "grooming",
    animalLabel: null,
    keywords: ["grooming", "shampoo", "brush", "hygiene", "bath", "nail", "dental"],
    href: null,
    live: false,
    subs: [
      { label: "Shampoo & Bath", href: null, live: false },
      { label: "Brushes & Combs", href: null, live: false },
      { label: "Nail Care", href: null, live: false },
      { label: "Dental Hygiene", href: null, live: false },
    ],
  },
  {
    key: "Food",
    label: "Food & Treats",
    icon: "food",
    animalLabel: null,
    keywords: ["food", "treat", "treats", "feeding", "diet", "snack", "chew"],
    href: null,
    live: false,
    subs: [
      { label: "Food", href: null, live: false },
      { label: "Treats", href: null, live: false },
      { label: "Special Diets", href: null, live: false },
      { label: "Feeding Accessories", href: null, live: false },
    ],
  },
  {
    key: "Bedding",
    label: "Bedding & Crates",
    icon: "bedding",
    animalLabel: null,
    keywords: ["bed", "beds", "crate", "bedding", "mat", "furniture", "habitat", "cage"],
    href: null,
    live: false,
    subs: [
      { label: "Beds", href: null, live: false },
      { label: "Crates", href: null, live: false },
      { label: "Mats & Covers", href: null, live: false },
    ],
  },
  {
    key: "Apparel",
    label: "Apparel & Accessories",
    icon: "apparel",
    animalLabel: null,
    keywords: ["apparel", "clothing", "clothes", "collar", "accessor", "sweater", "bandana"],
    href: null,
    live: false,
    subs: [
      { label: "Clothing", href: null, live: false },
      { label: "Collars & Tags", href: null, live: false },
      { label: "Harnesses", href: null, live: false },
      { label: "Accessories", href: null, live: false },
    ],
  },
]

/** Not in the live taxonomy tree — the comp's static departments, kept as
 *  client-side filters (owner ruling: Aquatics merges with Fish live). */
const STATIC_NODES: MarketSideNode[] = [
  {
    key: "Aquatics",
    label: "Aquatics",
    icon: "aquatics",
    animalLabel: null,
    keywords: ["aquatic", "aquarium", "water care", "filter", "pump"],
    href: null,
    live: false,
    subs: [
      { label: "Aquatic Habitats", href: null, live: false },
      { label: "Water Care", href: null, live: false },
      { label: "Aquatic Supplies", href: null, live: false },
    ],
  },
  {
    key: "Farm",
    label: "Farm & Ranch",
    icon: "farm",
    animalLabel: null,
    keywords: ["farm", "ranch", "poultry", "livestock", "feed"],
    href: null,
    live: false,
    subs: [
      { label: "Feed & Nutrition", href: null, live: false },
      { label: "Shelter & Bedding", href: null, live: false },
      { label: "Health & Care", href: null, live: false },
      { label: "Equipment", href: null, live: false },
    ],
  },
]

/** Live group name → owner intent labels (cross-animal filter buckets). */
function intentsForGroup(groupName: string | null): string[] {
  if (!groupName) return []
  const g = groupName.toLowerCase()
  const out: string[] = []
  if (/(food|treat|feeding|snack|chew)/.test(g)) out.push("Food & Treats")
  if (/(toy|training|enrichment)/.test(g)) out.push("Toys & Training")
  if (/(grooming|hygiene|cleanup|litter|cleaner|bath)/.test(g)) out.push("Grooming & Hygiene")
  if (/(bed|crate|furniture|habitat|cage|aquarium|bedding|containment)/.test(g)) out.push("Bedding & Crates")
  if (/(apparel|clothes|clothing|collar|accessor)/.test(g)) out.push("Apparel & Accessories")
  if (/(health|wellness|flea|supplement)/.test(g)) out.push("Pet Care & Health")
  if (/(outdoor|travel|carrier)/.test(g)) out.push("Outdoor & Travel")
  return out
}

/** Name-keyword intent fallback — the same intent buckets, matched on the
 *  product name for animal-level pool picks that carry no live group. */
function intentsForName(name: string): string[] {
  const n = name.toLowerCase()
  const out: string[] = []
  if (/(supplement|vitamin|probiotic|flea|medicine|dental|toothpaste|health|wellness)/.test(n)) {
    out.push("Pet Care & Health")
  } else if (/(shampoo|conditioner|wipe|grooming|brush|nail|perfume|deodor|powder|spray)/.test(n)) {
    out.push("Grooming & Hygiene")
  } else if (/(food|treat|kibble|feeding|snack|chew|bone|biscuit|nutrition|topper)/.test(n)) {
    out.push("Food & Treats")
  } else if (/(toy|ball|fetch|teaser|laser|scratch|tunnel|enrichment|training|clicker|leash|harness|collar)/.test(n)) {
    out.push("Toys & Training")
  } else if (/(bed|crate|cage|aquarium|tank|habitat|hammock|mat|pad|blanket|litter|fountain|bowl|feeder)/.test(n)) {
    out.push("Bedding & Crates")
  } else if (/(coat|clothes|clothing|sweater|hoodie|vest|costume|shirt|dress|bandana|apparel|carrier|travel|outdoor|walk|pouch|bag|shoes|socks)/.test(n)) {
    out.push("Apparel & Accessories")
  }
  return out
}

/** Owner intent label → the design eyebrow's short category word
 *  ("Food & Treats" → "Nutrition", matching the comp's
 *  “DOG · NUTRITION” / “CAT · PLAY” eyebrows). */
const INTENT_SHORT: Record<string, string> = {
  "Food & Treats": "Nutrition",
  "Toys & Training": "Play",
  "Grooming & Hygiene": "Grooming",
  "Bedding & Crates": "Habitat",
  "Apparel & Accessories": "Apparel",
  "Pet Care & Health": "Health",
  "Outdoor & Travel": "Travel",
}

/** The design card's eyebrow — “DOG · NUTRITION”: the animal plus the
 *  intent category the product actually belongs to (live group first,
 *  honest name-keyword fallback), never invented. */
export function eyebrowKind(animal: string, group: string | null, name: string): string {
  const intents = intentsForGroup(group).length
    ? intentsForGroup(group)
    : intentsForName(name)
  const short = intents.map((i) => INTENT_SHORT[i]).find(Boolean)
  return short ? `${animal} · ${short}` : animal
}

function badgeFor(p: { isOnSale?: boolean; isBestseller?: boolean; isNew?: boolean }): string | null {
  if (p.isOnSale) return "Sale"
  if (p.isBestseller) return "Bestseller"
  if (p.isNew) return "New"
  return null
}

// ------------------------------ pool ---------------------------------------

type PoolRow = { item: EntGridItem; animal: string; group: string | null; groupHref: string | null }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MEDIA_SQL = `
  SELECT m.catalog_item_id::text AS item_id, m.url, m.alt_text
    FROM public.commerce_product_media m
   WHERE m.catalog_item_id = ANY($1::uuid[])
   ORDER BY m.catalog_item_id, m.is_primary DESC, m.sort_order ASC NULLS LAST
`

/** Bulk multi-image load for a page of catalog items (ONE query): the
 *  card swipe strip's images, keyed by item id, primary first. Fail-soft —
 *  an empty map renders honest single-image cards, never fake media. */
export async function loadMediaForItems(
  itemIds: string[],
): Promise<Map<string, { url: string; alt: string | null }[]>> {
  const out = new Map<string, { url: string; alt: string | null }[]>()
  const ids = [...new Set(itemIds.filter((id) => id && UUID_RE.test(id)))]
  if (ids.length === 0) return out
  try {
    const rows = await pgQuery<{ item_id: string; url: string; alt_text: string | null }>(
      MEDIA_SQL,
      [ids],
    )
    for (const r of rows) {
      if (!r.url) continue
      const list = out.get(r.item_id) ?? []
      list.push({ url: String(r.url), alt: r.alt_text ? String(r.alt_text) : null })
      out.set(r.item_id, list)
    }
  } catch (err) {
    console.error("[market-data] loadMediaForItems failed:", err)
  }
  return out
}

/** The /shop product pool — SHARED Next data cache (owner directive
 *  2026-10-21): the pool is identical for every visitor, so the whole
 *  assembly (per-department grid picks + sold-by + media) executes once
 *  per 5 minutes for the entire fleet instead of per render. */
export async function getMarketPool(): Promise<MarketProduct[]> {
  return getMarketPoolShared()
}

const getMarketPoolShared = unstable_cache(
  async (): Promise<MarketProduct[]> => {
    const pool = await getMarketPoolFresh()
    // Never cache a wave-empty as truth (2026-10-21): this catalog always
    // has products, so an empty pool is a failed fill, not a result.
    if (pool.length === 0) throw new Error("[market] pool fill returned zero products")
    return pool
  },
  ["market-pool-v2"],
  { revalidate: 300, tags: ["catalog", "market-pool"] },
)

async function getMarketPoolFresh(): Promise<MarketProduct[]> {
  // No fail-soft wrapper: any failed read throws, and getMarketPoolShared
  // above refuses to cache a zero fill — the failure surfaces as an error.
  {
    // Warm the shared tree cache (resolveTaxPath reads it too).
    const tree = await getTaxonomyTree()

    // --- animal-level picks (one best-seller query per department) ---
    const animalRows = await Promise.all(
      ANIMAL_SCOPE.map(async ({ slug, label, per }) => {
        const resolved = await resolveTaxPath([slug])
        const nodeIds = resolved?.nodeIds ?? []
        if (nodeIds.length === 0) return [] as PoolRow[]
        const res = await queryEnterpriseTaxProducts({
          nodeIds,
          sort: "best-selling",
          perPage: Math.max(per, 4),
        })
        const items = (res?.items ?? []).filter((p) => p.image && p.priceCents > 0).slice(0, per)
        return items.map((item) => ({ item, animal: label, group: null, groupHref: null })) satisfies PoolRow[]
      }),
    )

    // --- group-tagged picks: the top 2 groups of the two rich taxonomies
    // (dog, cat) so intent categories filter on real group membership. The
    // monolithic animals (bird/reptile/small-animal/fish) have no distinct
    // groups — their items fall back to name-match intent filtering. ---
    const groupRows = await Promise.all(
      (["dog", "cat"] as const).map(async (slug) => {
        const animal = tree.find((a) => a.slug === slug)
        if (!animal) return [] as PoolRow[]
        const top = canonicalGroups(animal.groups)
          .filter((g) => g.productCount > 0)
          .slice(0, 2)
        const perGroup = await Promise.all(
          top.map(async (g) => {
            const resolved = await resolveTaxPath([slug, g.slug])
            const nodeIds = resolved?.nodeIds ?? []
            if (nodeIds.length === 0) return [] as PoolRow[]
            const res = await queryEnterpriseTaxProducts({
              nodeIds,
              sort: "best-selling",
              perPage: 4,
            })
            const items = (res?.items ?? []).filter((p) => p.image && p.priceCents > 0).slice(0, 3)
            const label = slug === "dog" ? "Dog" : "Cat"
            return items.map((item) => ({ item, animal: label, group: g.name, groupHref: `/shop/${slug}/${g.slug}` })) satisfies PoolRow[]
          }),
        )
        return perGroup.flat()
      }),
    )

    // --- merge: animal-level first, group rows enrich or append ---
    const byId = new Map<string, PoolRow>()
    for (const row of [...animalRows.flat(), ...groupRows.flat()]) {
      const existing = byId.get(row.item.id)
      if (existing) {
        if (!existing.group && row.group) {
          byId.set(row.item.id, { ...existing, group: row.group, groupHref: row.groupHref })
        }
      } else if (byId.size < 40) {
        byId.set(row.item.id, row)
      }
    }
    const rows = [...byId.values()].slice(0, 40)

    // --- REAL seller attribution + REAL media for the whole pool in two
    // bulk reads (sold-by + the multi-image rows behind the card swipe) ---
    const [soldByMap, mediaMap] = await Promise.all([
      loadSoldByForItems(rows.map((r) => r.item.id)),
      loadMediaForItems(rows.map((r) => r.item.id)),
    ])

    return rows.map(({ item, animal, group, groupHref }) => {
      const soldBy = soldByMap.get(item.id) ?? soldByAttribution([])
      const images = (mediaMap.get(item.id) ?? []).slice(0, 5)
      return {
        id: item.id,
        slug: item.slug,
        name: item.name,
        kind: eyebrowKind(animal, group, item.name),
        animal,
        group,
        groupHref,
        intents: intentsForGroup(group).length ? intentsForGroup(group) : intentsForName(item.name),
        priceCents: item.priceCents,
        compareAtPriceCents: item.compareAtPriceCents,
        image: item.image,
        images,
        alt: item.name,
        badge: badgeFor(item),
        ratingAvg: item.ratingAvg,
        ratingCount: item.ratingCount,
        description: item.shortDescription,
        inStock: item.inStock,
        sellerName: soldBy.name,
        sellerHref: soldBy.href,
      } satisfies MarketProduct
    })
  }
}

// ------------------------- all-products pages ------------------------------
// /shop = the ALL PRODUCTS page (owner spec, 2026-10-22): the grid lists the
// whole sellable catalog in pages of 48 (queryEnterpriseTaxProducts over the
// union of every animal department's subtree), and the client appends pages
// through /api/shop/products — the Load More button. The item mapping below
// is the pool's own (same card, same sold-by + media bulk reads), so a card
// on /shop is identical to a card anywhere else in the market skin.

export const ALL_PRODUCTS_PER_PAGE = 48

const ALL_SCOPE_DEPARTMENTS: { slug: string; label: string }[] = [
  { slug: "dog", label: "Dog" },
  { slug: "cat", label: "Cat" },
  { slug: "bird", label: "Bird" },
  { slug: "reptile", label: "Reptiles" },
  { slug: "small-pet", label: "Small Animal" },
  { slug: "fish", label: "Fish" },
]

const ALL_PRODUCTS_SORTS: Record<string, string> = {
  featured: "best-selling",
  "best-selling": "best-selling",
  "price-low": "price-asc",
  "price-asc": "price-asc",
  "price-high": "price-desc",
  "price-desc": "price-desc",
  rating: "top-rated",
  "top-rated": "top-rated",
  newest: "newest",
}

export type AllProductsPage = {
  items: MarketProduct[]
  total: number
  page: number
  pages: number
}

export async function getAllProductsPage(opts: {
  /** Toolbar pill key or department slug; anything else = the whole catalog. */
  animal?: string
  sort?: string
  page?: number
  perPage?: number
}): Promise<AllProductsPage> {
  const page = Math.max(1, opts.page ?? 1)
  const perPage = Math.min(96, Math.max(1, opts.perPage ?? ALL_PRODUCTS_PER_PAGE))
  const sort = ALL_PRODUCTS_SORTS[opts.sort ?? "featured"] ?? "best-selling"
  const wanted = (opts.animal ?? "All").trim().toLowerCase()
  const single = ALL_SCOPE_DEPARTMENTS.find(
    (d) => d.label.toLowerCase() === wanted || d.slug === wanted,
  )
  const departments = single ? [single] : ALL_SCOPE_DEPARTMENTS

  {
    const resolved = await Promise.all(
      departments.map((d) => resolveTaxPath([d.slug])),
    )
    const nodeIds = [...new Set(resolved.flatMap((r) => r?.nodeIds ?? []))]
    if (nodeIds.length === 0) return { items: [], total: 0, page, pages: 0 }

    const res = await queryEnterpriseTaxProducts({ nodeIds, sort, page, perPage })
    const entItems = res.items ?? []
    if (entItems.length === 0) {
      return { items: [], total: res.total ?? 0, page, pages: res.pages ?? 0 }
    }

    // Animal label per item: the scope itself for a single department; for
    // the whole-catalog scope, each item's PRIMARY taxonomy link walked to
    // its tree root (one bulk read + the cached tree).
    let animalByItem = new Map<string, string>()
    if (single) {
      animalByItem = new Map(entItems.map((i) => [i.id, single.label]))
    } else {
      const tree = await getTaxonomyTree()
      const labelBySlug = new Map(ALL_SCOPE_DEPARTMENTS.map((d) => [d.slug, d.label]))
      labelBySlug.set("small-animal", "Small Animal")
      const rootLabelByNode = new Map<string, string>()
      for (const a of tree) {
        const label = labelBySlug.get(a.slug) ?? a.name
        rootLabelByNode.set(a.id, label)
        for (const g of a.groups) {
          rootLabelByNode.set(g.id, label)
          for (const s of g.subcategories) {
            rootLabelByNode.set(s.id, label)
            for (const l4 of s.children) rootLabelByNode.set(l4.id, label)
          }
        }
      }
      const links = await pgQuery<{ item_id: string; node_id: string }>(
        `SELECT ci.id::text AS item_id, ptn.taxonomy_node_id::text AS node_id
           FROM commerce_catalog_items ci
           JOIN erp_product_skus es ON es.id = ci.sku_id
           JOIN product_taxonomy_nodes ptn ON ptn.product_id = es.product_id AND ptn.is_primary
          WHERE ci.id = ANY($1::uuid[])`,
        [entItems.map((i) => i.id)],
      )
      for (const row of links) {
        const label = rootLabelByNode.get(row.node_id)
        if (label) animalByItem.set(row.item_id, label)
      }
    }

    const [soldByMap, mediaMap] = await Promise.all([
      loadSoldByForItems(entItems.map((i) => i.id)),
      loadMediaForItems(entItems.map((i) => i.id)),
    ])

    const items = entItems.map((item) => {
      const soldBy = soldByMap.get(item.id) ?? soldByAttribution([])
      const images = (mediaMap.get(item.id) ?? []).slice(0, 5)
      const animal = animalByItem.get(item.id) ?? "Pet Supplies"
      return {
        id: item.id,
        slug: item.slug,
        name: item.name,
        kind: eyebrowKind(animal, null, item.name),
        animal,
        group: null,
        groupHref: null,
        intents: intentsForName(item.name),
        priceCents: item.priceCents,
        compareAtPriceCents: item.compareAtPriceCents,
        image: item.image,
        images,
        alt: item.name,
        badge: badgeFor(item),
        ratingAvg: item.ratingAvg,
        ratingCount: item.ratingCount,
        description: item.shortDescription,
        inStock: item.inStock,
        sellerName: soldBy.name,
        sellerHref: soldBy.href,
      } satisfies MarketProduct
    })

    return { items, total: res.total ?? items.length, page, pages: res.pages ?? 0 }
  }
}

// ---------------------------- taxonomy -------------------------------------

const ANIMAL_NODE_META: Record<
  string,
  { label: string; icon: string }
> = {
  dog: { label: "Dogs", icon: "dog" },
  cat: { label: "Cats", icon: "cat" },
  bird: { label: "Birds", icon: "bird" },
  "small-animal": { label: "Small Pets", icon: "smallpet" },
  reptile: { label: "Reptiles", icon: "reptile" },
  fish: { label: "Fish", icon: "fish" },
}

/** Owner's preferred display order for the sidebar parents. */
const ANIMAL_ORDER = ["dog", "cat", "bird", "small-animal", "reptile", "fish"]

/** The animal label the client's pool filter matches against. */
const ANIMAL_POOL_LABEL: Record<string, string> = {
  dog: "Dog",
  cat: "Cat",
  bird: "Bird",
  "small-animal": "Small Animal",
  reptile: "Reptiles",
  fish: "Fish",
}

export async function getMarketTaxonomy(): Promise<MarketTaxonomy> {
  const tree = await getTaxonomyTree()
  const nodes: MarketSideNode[] = []

  // All Products — resets the grid.
  nodes.push({
    key: "All",
    label: "All Products",
    icon: "grid",
    animalLabel: null,
    keywords: [],
    href: null,
    live: true,
    subs: [],
  })

  // Live animals first (parents first — owner ruling), live groups as the
  // expandable subcategories with REAL /shop/{animal}/{group} hrefs.
  const ordered = ANIMAL_ORDER.map((slug) => tree.find((a) => a.slug === slug)).filter(
    (a): a is NonNullable<typeof a> => !!a,
  )
  for (const animal of ordered) {
    const meta = ANIMAL_NODE_META[animal.slug] ?? { label: animal.name, icon: "more" }
    const groups = canonicalGroups(animal.groups).filter((g) => g.productCount > 0)

    let subs: MarketSideSub[]
    if (groups.length > 1) {
      // Rich taxonomy (dog, cat): the live groups ARE the subcategories.
      subs = groups.slice(0, 8).map((g) => ({
        label: g.name,
        href: `/shop/${animal.slug}/${g.slug}`,
        live: true,
        productCount: g.productCount,
      }))
    } else if (groups.length === 1) {
      // Monolithic taxonomy (bird, reptile, small-animal, fish): the live
      // L3 subcategories are the subcategories (real deep hrefs).
      const g = groups[0]
      subs = g.subcategories
        .filter((s) => s.productCount > 0)
        .slice(0, 8)
        .map((s) => ({
          label: s.name,
          href: `/shop/${animal.slug}/${g.slug}/${s.slug}`,
          live: true,
          productCount: s.productCount,
        }))
    } else {
      subs = []
    }

    nodes.push({
      key: meta.label,
      label: meta.label,
      icon: meta.icon,
      animalLabel: ANIMAL_POOL_LABEL[animal.slug] ?? animal.name,
      keywords: [],
      href: `/shop/${animal.slug}`,
      live: true,
      productCount: animal.productCount,
      subs,
    })
  }

  // Aquatics + Farm & Ranch (not live) then the 7 intent categories.
  nodes.push(...STATIC_NODES, ...INTENT_NODES)

  return { nodes }
}

// ---------------------------------------------------------------------------
// CATEGORY-PAGE SIDEBAR (Task 3) — the same tree/order as the /shop landing's
// sidebar, resolved against the CURRENT category route so the market sidebar
// renders PARENTS FIRST with the current category's chain active + expanded:
//   /shop/dog            → "Dogs" row active + expanded
//   /shop/dog/food       → "Dogs" expanded, "Food" sub active
//   /shop/bird/<g>/<sub> → "Birds" expanded, the matching L3 sub active
// Static/intent nodes (Aquatics, Farm & Ranch, the 7 intent categories) have
// no live node — they link to /shop (the landing filters them client-side),
// never a dead link. A taxonomy failure propagates from getMarketTaxonomy
// as an error (the taxonomy layer serves its last-good tree first).
// ---------------------------------------------------------------------------

export type MarketSidebarInfo = {
  nodes: MarketSideNode[]
  /** The sidebar node whose row is active (null on unmatched pages). */
  activeKey: string | null
  /** The active sub row's href (when the current page is a group/sub page —
   *  then the parent stays expanded but NOT active). */
  activeSubHref: string | null
  /** Node keys whose subcategory list starts expanded. */
  expandedKeys: string[]
}

export async function getMarketSidebar(path: string): Promise<MarketSidebarInfo> {
  const taxonomy = await getMarketTaxonomy()
  const current = (path || "/shop").replace(/\/+$/, "")
  let activeKey: string | null = null
  let activeSubHref: string | null = null
  const expandedKeys: string[] = []

  for (const node of taxonomy.nodes) {
    if (!node.live || !node.href) continue
    if (current === node.href) {
      activeKey = node.key
      expandedKeys.push(node.key)
      break
    }
    if (current.startsWith(`${node.href}/`)) {
      expandedKeys.push(node.key)
      const sub = node.subs.find(
        (s) => !!s.href && (current === s.href || current.startsWith(`${s.href}/`)),
      )
      if (sub?.href) {
        activeSubHref = sub.href
      } else {
        // Page sits under the animal but no group row matches (deep L4 or
        // unmatched live group) — the animal row itself stays active.
        activeKey = node.key
      }
      break
    }
  }

  return { nodes: taxonomy.nodes, activeKey, activeSubHref, expandedKeys }
}

// ---------------------------------------------------------------------------
// CATEGORY-PAGE BRANCH SIDEBAR (owner directive 2026-10-23) — the sidebar on
// a category page shows THE CATEGORY'S OWN BRANCH, not the whole animal
// tree: the current category at the TOP LEVEL with its children under it
// (recursively to L4), and the animal ancestor row above. This mirrors the
// original production repo's context-aware ShopSidebar nav exactly:
//
//   /shop/dog                          → "Dogs" root + its departments
//   /shop/dog/grooming-bathing         → "Dogs" ancestor, "Grooming & Bathing"
//                                        root with its L3 subs (+ L4) under it
//   /shop/dog/grooming-bathing/<sub>   → same tree, <sub> row active
//
// A shopper deep in the grid never scrolls up to the circle strip — the
// whole aisle is one click away in the sticky rail.
//
// Monolithic animals (bird/reptile/fish/small-animal — one live group): the
// ANIMAL is the root with the group's L3 subs as children at every depth
// (same tree the /shop landing shows for them).
//
// Returns null for anything that is not a fully-resolved canonical LIVE
// category path (merch collections, legacy mini-catalog routes, spec-tree
// static fallbacks, aliases) — the caller falls back to the full tree.
// ---------------------------------------------------------------------------

export type CategoryBranchNode = {
  key: string
  label: string
  href: string
  active: boolean
  productCount: number | null
  children: CategoryBranchNode[]
}

export type CategorySidebarData = {
  /** Ancestor rows above the branch root (e.g. "Dogs" on a department page). */
  ancestors: { label: string; href: string }[]
  /** The branch root — the current page's category, children under it. */
  root: CategoryBranchNode
  /** Sidebar icon key for the root row (the animal's icon). */
  iconKey: string
  /** The drill-down's final level (owner spec): the brands carried in the
   *  CURRENT category, each a link that filters the current page's grid
   *  to that brand — the same ?brand= param the filter drawer produces. */
  brands: { name: string; count: number; href: string }[]
  /** Display label of the current category the brands belong to. */
  brandsLabel: string
}

function branchNode(
  key: string,
  label: string,
  href: string,
  active: boolean,
  productCount: number | null,
  children: CategoryBranchNode[] = [],
): CategoryBranchNode {
  return { key, label, href, active, productCount, children }
}

/** An L3 subcategory node with its L4 children (href-exact active marks).
 *  NAV PRUNING (owner, 2026-10-25: "We shouldn't have any inactive
 *  categories"): a node with ZERO products in its subtree (productCount
 *  is the subtree rollup) never renders as a nav row — it is a dead-end
 *  destination. The ACTIVE node is exempt: the page you are on keeps its
 *  row. Returns null for a pruned node; callers filter nulls out. */
function subBranch(
  animalSlug: string,
  groupSlug: string,
  s: { slug: string; name: string; productCount: number; children?: { slug: string; name: string; productCount?: number }[] },
  current: string,
): CategoryBranchNode | null {
  const href = `/shop/${animalSlug}/${groupSlug}/${s.slug}`
  const active = current === href
  if (!active && s.productCount <= 0) return null
  const l4 = (s.children ?? [])
    .filter((c) => (c.productCount ?? 1) > 0 || current === `${href}/${c.slug}`)
    .map((c) =>
      branchNode(
        `${animalSlug}/${groupSlug}/${s.slug}/${c.slug}`,
        c.name,
        `${href}/${c.slug}`,
        current === `${href}/${c.slug}`,
        c.productCount ?? null,
      ),
    )
  return branchNode(
    `${animalSlug}/${groupSlug}/${s.slug}`,
    s.name,
    href,
    active,
    s.productCount,
    l4,
  )
}

/** subBranch over a subcategory list, pruned nodes removed. */
function subBranches(
  animalSlug: string,
  groupSlug: string,
  subs: { slug: string; name: string; productCount: number; children?: { slug: string; name: string; productCount?: number }[] }[],
  current: string,
): CategoryBranchNode[] {
  return subs
    .map((s) => subBranch(animalSlug, groupSlug, s, current))
    .filter((n): n is CategoryBranchNode => n !== null)
}

export async function getCategorySidebar(path: string): Promise<CategorySidebarData | null> {
  const current = (path || "/shop").replace(/\/+$/, "")
  const segments = current.replace(/^\/shop\/?/, "").split("/").filter(Boolean)
  if (segments.length === 0) return null

  // A resolver failure throws (the taxonomy layer serves its last-good
  // index before throwing): a DB failure must not read as "not a live
  // category path", which is what a null return means here.
  const resolved: Awaited<ReturnType<typeof resolveTaxPath>> = await resolveTaxPath(segments)
  // Only fully-resolved canonical LIVE paths drive the branch sidebar —
  // alias hits (canonicalPath), misses and 404s fall back to the full tree.
  if (!resolved || resolved.notFound || resolved.canonicalPath) return null

  const animal = resolved.animal
  // Match the /shop landing sidebar's labels exactly ("Dogs", "Cats", …).
  const animalName = ANIMAL_NODE_META[animal.slug]?.label ?? animal.name.replace(/ Supplies/, "")
  const animalHref = `/shop/${animal.slug}`
  const iconKey = ANIMAL_NODE_META[animal.slug]?.icon ?? "more"
  const groups = canonicalGroups(animal.groups)
  if (groups.length === 0) return null

  // The drill-down's brands level (owner spec: animal → subcategories →
  // sub-subcategories → the BRANDS associated with that category). Scope =
  // the resolver's subtree id set for the deepest resolved node; on an
  // animal landing the resolver scopes to the animal node alone, so the
  // scope expands to the animal's whole shaped subtree. Each brand links
  // back to THIS page with the drawer's own ?brand= filter applied.
  const brandsLabel = resolved.sub?.name ?? resolved.group?.name ?? animalName
  const brandScopeIds =
    resolved.group || resolved.sub
      ? resolved.nodeIds
      : [
          animal.id,
          ...animal.groups.flatMap((g) => [
            g.id,
            ...g.subcategories.flatMap((s) => [s.id, ...(s.children ?? []).map((c) => c.id)]),
          ]),
        ]
  const brandFacets = await getTaxFacets(brandScopeIds)
  const brands = brandFacets.brands.map((b) => ({
    name: b.name,
    count: b.count,
    href: `${current}?brand=${encodeURIComponent(b.name)}`,
  }))

  // Monolithic taxonomy (bird/reptile/fish/small-animal): the animal is the
  // root at every depth; children = the single group's L3 subs. Same tree
  // the /shop landing sidebar shows for these animals.
  if (groups.length === 1) {
    const g = groups[0]
    const children = subBranches(animal.slug, g.slug, g.subcategories, current)
    return {
      ancestors: [],
      root: branchNode(
        animal.slug,
        animalName,
        animalHref,
        current === animalHref,
        animal.productCount,
        children,
      ),
      iconKey,
      brands,
      brandsLabel,
    }
  }

  // Rich taxonomy (dog/cat).
  if (!resolved.group) {
    // Animal landing — root = the animal with its departments as children.
    // Departments with zero products in their subtree are pruned from the
    // nav (owner: no inactive categories); the current page is the animal
    // itself here, so no group row is ever the active one on this path.
    const children = groups
      .filter((g) => g.productCount > 0)
      .map((g) =>
        branchNode(
          `${animal.slug}/${g.slug}`,
          g.name,
          `${animalHref}/${g.slug}`,
          current === `${animalHref}/${g.slug}`,
          g.productCount,
          subBranches(animal.slug, g.slug, g.subcategories, current),
        ),
      )
    return {
      ancestors: [],
      root: branchNode(animal.slug, animalName, animalHref, current === animalHref, animal.productCount, children),
      iconKey,
      brands,
      brandsLabel,
    }
  }

  // Department or deeper — root = the department with its L3 (+L4) children;
  // the current sub (or L4) row carries the active mark. This is the owner's
  // exact description: "the category associated with grooming supplies shows
  // at the top level with the children under it."
  const g = resolved.group
  const groupHref = `${animalHref}/${g.slug}`
  return {
    ancestors: [{ label: animalName, href: animalHref }],
    root: branchNode(
      `${animal.slug}/${g.slug}`,
      g.name,
      groupHref,
      current === groupHref,
      g.productCount,
      subBranches(animal.slug, g.slug, g.subcategories, current),
    ),
    iconKey,
    brands,
    brandsLabel,
  }
}

// ---------------------------------------------------------------------------
// toMarketGridItem — map a Plp grid row (LIVE TaxProduct OR the legacy
// merch/mini-catalog row) into the serializable MarketGridItem the market
// cards + PDP overlay render. Seller attribution, ratings, badges, and prices
// pass through from the REAL data — nothing is faked.
// ---------------------------------------------------------------------------

export function toMarketGridItem(
  p: {
    id: string
    name: string
    slug: string
    brand?: string | null
    category?: string | null
    image?: string | null
    alt?: string | null
    /** Optional multi-image strip (real commerce_product_media rows) —
     *  surfaced as MarketGridItem.images for the card swipe carousel. */
    images?: { url: string; alt: string | null }[]
    shortDescription?: string | null
    priceCents?: number | null
    compareAtPriceCents?: number | null
    isOnSale?: boolean
    isNew?: boolean
    isBestseller?: boolean
    inStock?: boolean
    ratingAvg?: number | null
    ratingCount?: number
    rating?: { avg: number; count: number } | null
    soldBy?: { name: string; href: string | null } | null
    /** Live taxonomy group when the grid scope resolved one (department
     *  pages) — feeds the design's “DOG · NUTRITION” eyebrow. */
    group?: string | null
    /** Legacy rows carry `stock` (null = untracked) instead of inStock. */
    stock?: number | null
  },
  opts: {
    animalLabel?: string | null
    fallbackImage?: string | null
    /** The page's own category scope (department/sub name + REAL href) —
     *  overrides the item-level group so the PDP breadcrumb's [Category]
     *  crumb matches the page the visitor is browsing. */
    group?: string | null
    groupHref?: string | null
  } = {},
): MarketGridItem {
  // Eyebrow — the design's “DOG · NUTRITION”: the animal label plus the
  // intent category the product belongs to (live group first, honest
  // name-keyword fallback). Supplier names are NEVER shown (R5).
  const animalLabel = opts.animalLabel ?? null
  const group = opts.group ?? p.group ?? null
  const groupHref = opts.groupHref ?? (p.group ? groupHrefFor(opts.animalLabel, p.group) : null)
  const kind = animalLabel
    ? eyebrowKind(animalLabel, group, p.name)
    : (() => {
        const intents = intentsForName(p.name)
        const short = intents.map((i) => INTENT_SHORT[i]).find(Boolean)
        return short ?? "Marketplace"
      })()

  const ratingCount = p.ratingCount ?? p.rating?.count ?? 0
  const ratingAvg = p.ratingAvg ?? p.rating?.avg ?? null
  const soldBy = p.soldBy ?? soldByAttribution([])
  const inStock = p.inStock ?? (p.stock == null || p.stock > 0)

  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    kind: kind || "Marketplace",
    priceCents: p.priceCents ?? null,
    compareAtPriceCents: p.compareAtPriceCents ?? null,
    image: p.image ?? opts.fallbackImage ?? null,
    images: (p.images ?? []).slice(0, 5),
    alt: p.alt || p.name,
    badge: badgeFor(p),
    ratingAvg: ratingAvg != null && ratingCount > 0 ? ratingAvg : null,
    ratingCount,
    description: p.shortDescription ?? null,
    inStock,
    sellerName: soldBy.name,
    sellerHref: soldBy.href,
    animal: opts.animalLabel ?? null,
    group,
    groupHref,
  }
}

/** Best-effort REAL category href for a grid item's live taxonomy group —
 *  the PDP breadcrumb [Category] crumb. Only the two rich taxonomies
 *  (dog/cat) resolve group slugs; anything else stays null (no crumb). */
function groupHrefFor(animalLabel: string | null | undefined, group: string): string | null {
  const slug = ANIMAL_SLUGS[animalLabel ?? ""]
  if (!slug) return null
  return `/shop/${slug}/${group
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")}`
}

/** Animal label → live department slug (crumbs + any animal-level link). */
const ANIMAL_SLUGS: Record<string, string> = {
  Dog: "dog",
  Cat: "cat",
  Bird: "bird",
  Reptiles: "reptile",
  "Small Animal": "small-pet",
  Fish: "fish",
}

// ---------------------------------------------------------------------------
// UNIFIED MARKET TREE (owner directive 2026-10-21) — the marketplace sidebar
// reorganized into the EXACT same 7 top-level categories as the Pet
// Education blog (src/lib/taxonomy/unified.ts):
//
//   1. Nutrition & Feeding   → Feeding & Watering, Treats
//   2. Grooming & Hygiene    → Grooming Essentials ("one grooming hierarchy
//                              — everything that says grooming goes under it")
//   3. Wellness & Health     → Wellness
//   4. Gear, Apparel & Furniture → Beds & Furniture, Apparel & Accessories,
//                              Collars, Harnesses & Leashes
//   5. Travel & Outdoor      → Travel & Outdoor
//   6. Enrichment & Play     → Chew Toys
//   7. Animals               → the live species routes (Dog, Cat, Fish &
//                              Aquatics, Bird, Reptile, Small Animal), each
//                              expanding to its live groups/subs
//
// Every row is a REAL crawlable route:
//   • functional sub rows → /shop/<category>/<sub> (cross-animal hubs, the
//     scopes UNION the mapped live nodes)
//   • under each sub: the per-animal live aisles (e.g. Dog Grooming →
//     /shop/dog/grooming)
//   • Animals → species → canonical groups → subs (the live routes)
// ---------------------------------------------------------------------------

import {
  UNIFIED_CATEGORIES,
  UNIFIED_SUB_SLUGS,
  UNIFIED_SUB_NAMES,
  MARKET_NODE_MAP,
  ANIMALS_CATEGORY_CHILDREN,
  type MarketNodeRef,
  type UnifiedCategoryDef,
} from "@/lib/taxonomy/unified"

export type MarketUnifiedNode = {
  key: string
  label: string
  href: string
  /** Twin-route hrefs that resolve to the SAME aisle (concept twins in
   *  the live taxonomy, e.g. /shop/dog/grooming and
   *  /shop/dog/dog-grooming-supplies) — the active/trail matching checks
   *  them so the current page always highlights its own row. */
  altHrefs?: string[]
  /** Icon key for the TOP rows (SIDEBAR_ICONS). */
  icon?: string
  /** Live product count for the subtree (0 when unknown). */
  productCount: number
  children?: MarketUnifiedNode[]
}

/** The route animal slug for a live animal node slug (small-animal → small-pet). */
const ROUTE_ANIMAL: Record<string, string> = {
  dog: "dog",
  cat: "cat",
  bird: "bird",
  reptile: "reptile",
  fish: "fish",
  "small-animal": "small-pet",
}

/** Resolve the mapped live nodes for one unified sub slug → live tree rows
 *  (one row per animal — its richest mapped group) + the union of their
 *  nodeIds for the /shop/<category>/<sub> hub scope. Fail-soft: a missing
 *  ref renders no row and contributes no scope (never a dead link). */
async function mappedLiveNodes(subSlug: string): Promise<{
  rows: MarketUnifiedNode[]
  nodeIds: string[]
  count: number
}> {
  const refs = MARKET_NODE_MAP[subSlug] ?? []
  const tree = await getTaxonomyTree()
  const rows: MarketUnifiedNode[] = []
  const nodeIds: string[] = []
  let count = 0

  // Best group per animal (most products) = the row; ALL mapped groups of
  // that animal contribute to the hub scope.
  const byAnimal = new Map<string, MarketNodeRef[]>()
  for (const ref of refs) {
    const list = byAnimal.get(ref.animal) ?? []
    list.push(ref)
    byAnimal.set(ref.animal, list)
  }

  for (const [animalSlug, animalRefs] of byAnimal) {
    const animal = tree.find((a) => a.slug === animalSlug)
    if (!animal) continue
    let best: { name: string; slug: string; productCount: number } | null = null
    for (const ref of animalRefs) {
      const group = animal.groups.find((g) => g.slug === ref.group)
      if (!group) continue
      nodeIds.push(group.id)
      count += group.productCount
      if (!best || group.productCount > best.productCount) {
        best = { name: group.name, slug: group.slug, productCount: group.productCount }
      }
    }
    if (best) {
      const routeAnimal = ROUTE_ANIMAL[animalSlug] ?? animalSlug
      // Concept twins route to the same aisle — surface them as altHrefs so
      // whichever twin URL the shopper is on, the row is active.
      const twins = (DEPT_TWINS[`${animalSlug}/${best.slug}`] ?? []).filter((t) =>
        animal.groups.some((g) => g.slug === t),
      )
      rows.push({
        key: `${subSlug}/${animalSlug}`,
        label: best.name,
        href: `/shop/${routeAnimal}/${best.slug}`,
        altHrefs: twins.map((t) => `/shop/${routeAnimal}/${t}`),
        productCount: best.productCount,
      })
    }
  }
  rows.sort((a, b) => b.productCount - a.productCount)
  return { rows, nodeIds, count }
}

/** The unified 7-category market tree (LIVE data, cached by the tree layer). */
/** The unified market tree assembly — SHARED Next data cache, same
 *  reasoning as the pool: visitor-independent, assembled once per
 *  5 minutes for the fleet. */
export async function getUnifiedMarketTree(): Promise<MarketUnifiedNode[]> {
  return getUnifiedMarketTreeShared()
}

const getUnifiedMarketTreeShared = unstable_cache(
  async (): Promise<MarketUnifiedNode[]> => {
    const tree = await getUnifiedMarketTreeFresh()
    if (tree.length === 0) throw new Error("[market] unified tree fill returned zero nodes")
    return tree
  },
  ["market-tree-v2"],
  { revalidate: 300, tags: ["catalog", "market-tree"] },
)

async function getUnifiedMarketTreeFresh(): Promise<MarketUnifiedNode[]> {
  const tree = await getTaxonomyTree()
  const out: MarketUnifiedNode[] = []

  for (const cat of UNIFIED_CATEGORIES) {
    if (cat.slug === "animals") {
      // 7. Animals — the live species, each expanding to its live taxonomy.
      const children: MarketUnifiedNode[] = []
      for (const species of ANIMALS_CATEGORY_CHILDREN) {
        const live = tree.find((a) => a.slug === species.liveSlug)
        if (!live) continue
        const routeAnimal = ROUTE_ANIMAL[species.liveSlug] ?? species.liveSlug
        let subs: MarketUnifiedNode[] = []
        const groups = canonicalGroups(live.groups).filter((g) => g.productCount > 0)
        if (groups.length > 1) {
          // Rich taxonomy (dog/cat): species → canonical groups → subs.
          subs = groups.map((g) => ({
            key: `animals/${species.liveSlug}/${g.slug}`,
            label: g.name,
            href: `/shop/${routeAnimal}/${g.slug}`,
            // Concept twins route to the same aisle — both stay "active".
            altHrefs: (DEPT_TWINS[`${species.liveSlug}/${g.slug}`] ?? [])
              .filter((t) => live.groups.some((x) => x.slug === t))
              .map((t) => `/shop/${routeAnimal}/${t}`),
            productCount: g.productCount,
            children: g.subcategories.map((s) => ({
              key: `animals/${species.liveSlug}/${g.slug}/${s.slug}`,
              label: s.name,
              href: `/shop/${routeAnimal}/${g.slug}/${s.slug}`,
              productCount: s.productCount,
            })),
          }))
        } else if (groups.length === 1) {
          // Monolithic species (bird/reptile/fish/small-animal): the single
          // group's L3 subs ARE the leaves.
          const g = groups[0]
          subs = g.subcategories.map((s) => ({
            key: `animals/${species.liveSlug}/${g.slug}/${s.slug}`,
            label: s.name,
            href: `/shop/${routeAnimal}/${g.slug}/${s.slug}`,
            productCount: s.productCount,
          }))
        }
        children.push({
          key: `animals/${species.liveSlug}`,
          label: species.label,
          href: species.href,
          productCount: live.productCount,
          children: subs,
        })
      }
      out.push({
        key: "animals",
        label: cat.name,
        href: "/shop/animals",
        icon: cat.icon,
        productCount: children.reduce((s, c) => s + c.productCount, 0),
        children,
      })
      continue
    }

    // The 6 functional categories: subs (cross-animal hub routes) with the
    // per-animal live aisles under them.
    const children: MarketUnifiedNode[] = []
    let scopeIds: string[] = []
    let count = 0
    for (const subSlug of UNIFIED_SUB_SLUGS[cat.slug] ?? []) {
      const mapped = await mappedLiveNodes(subSlug)
      scopeIds = scopeIds.concat(mapped.nodeIds)
      count += mapped.count
      children.push({
        key: `${cat.slug}/${subSlug}`,
        label: UNIFIED_SUB_NAMES[subSlug] ?? subSlug,
        href: `/shop/${cat.slug}/${subSlug}`,
        productCount: mapped.count,
        children: mapped.rows,
      })
    }
    out.push({
      key: cat.slug,
      label: cat.name,
      href: `/shop/${cat.slug}`,
      icon: cat.icon,
      productCount: count,
      children,
    })
  }
  return out
}

export type UnifiedMarketScope = {
  category: UnifiedCategoryDef
  sub: { slug: string; name: string } | null
  /** LIVE node ids for the cross-animal scope (union of the mapped nodes). */
  nodeIds: string[]
  title: string
  count: number
}

/** Resolve /shop/<category> and /shop/<category>/<sub> against the unified
 *  taxonomy → the cross-animal scope the PLP renders. Null when the segments
 *  are not a unified route (the caller falls through to the live resolver). */
export async function resolveUnifiedMarketScope(
  segments: string[],
): Promise<UnifiedMarketScope | null> {
  if (segments.length === 0 || segments.length > 2) return null
  const cat = UNIFIED_CATEGORIES.find((c) => c.slug === segments[0])
  if (!cat) return null

  // /shop/animals — the all-species scope (every live animal's subtree).
  if (cat.slug === "animals") {
    if (segments.length > 1) return null
    const tree = await getTaxonomyTree()
    const nodeIds: string[] = []
    let count = 0
    for (const species of ANIMALS_CATEGORY_CHILDREN) {
      const live = tree.find((a) => a.slug === species.liveSlug)
      if (!live) continue
      nodeIds.push(live.id)
      count += live.productCount
    }
    return { category: cat, sub: null, nodeIds, title: cat.name, count }
  }

  const subSlugs = UNIFIED_SUB_SLUGS[cat.slug] ?? []
  if (segments.length === 2) {
    if (!subSlugs.includes(segments[1])) return null
    const mapped = await mappedLiveNodes(segments[1])
    if (mapped.nodeIds.length === 0) return null
    return {
      category: cat,
      sub: { slug: segments[1], name: UNIFIED_SUB_NAMES[segments[1]] ?? segments[1] },
      nodeIds: mapped.nodeIds,
      title: UNIFIED_SUB_NAMES[segments[1]] ?? segments[1],
      count: mapped.count,
    }
  }

  // /shop/<category> hub — union of every sub's mapped nodes.
  let nodeIds: string[] = []
  let count = 0
  for (const subSlug of subSlugs) {
    const mapped = await mappedLiveNodes(subSlug)
    nodeIds = nodeIds.concat(mapped.nodeIds)
    count += mapped.count
  }
  if (nodeIds.length === 0) return null
  return { category: cat, sub: null, nodeIds, title: cat.name, count }
}
