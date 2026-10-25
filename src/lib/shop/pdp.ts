// ---------------------------------------------------------------------------
// pdp — the single loader behind /products/[slug].
//
//   ENTERPRISE catalog (getCatalogProductBySlugStrict over
//   commerce_catalog_items) — every sellable item, including the whole
//   former feed catalog, which was migrated into commerce_catalog_items
//   (the feed-era `products` / `product_variants` / `product_media`
//   tables were dropped). Mapped onto the shared PdpData contract by
//   mapLegacyToPdp. A trailing-hash slug (…-ab12cd) retries the same
//   lookup with the suffix stripped.
//
// The previous loader loaded the ENTIRE catalog into memory on every product
// view (listCatalogProducts) plus the whole nav tree — that is what pushed
// the Supabase session pooler past its 15-client limit (EMAXCONNSESSION) and
// made PDPs take 7-11s to render. This loader does neither.
// ---------------------------------------------------------------------------

import type { PdpData, MiniRec, PdpReview } from "@/lib/shop/taxonomy-db"
import { loadSoldByForItems } from "@/lib/sellers/sold-by"
import { soldByAttribution } from "@/lib/shop/types"
import { getCatalogProductBySlug, getCatalogProductBySlugStrict, getProductVariantsByCjPid, queryEnterpriseTaxProducts, type EntGridItem } from "@/lib/enterprise/catalog"
import { pgQuery } from "@/lib/pg"
import { subtreeNodeIds } from "@/lib/shop/taxonomy-db"
import { repo } from "@/lib/repo"
import { cached } from "@/lib/cache"

const hasText = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0

function composeLegacyQa(p: {
  name: string
  brand: string | null
  specifications: string | null
  directions: string | null
  warranty: string | null
  inStock: boolean
}): PdpData["qa"] {
  const qa: PdpData["qa"] = []
  const specs = (p.specifications ?? "").split("·").map((s) => s.trim()).filter(Boolean)
  if (specs.length > 0) {
    qa.push({ question: "What are the key details of this product?", answer: specs.slice(0, 3).join(" · ") })
  }
  if (hasText(p.directions)) {
    qa.push({ question: `How do I use the ${p.name}?`, answer: p.directions.split(/(?<=\.)\s+/).slice(0, 2).join(" ").slice(0, 320) })
  }
  if (hasText(p.warranty)) {
    qa.push({ question: "Is there a warranty?", answer: p.warranty.slice(0, 300) })
  }
  qa.push({
    question: "Can I pick this up at the Memphis shop instead of shipping?",
    answer:
      "Yes — order online and choose in-store pickup at 699 Waring Rd, Memphis, TN. We'll text you when it's ready (usually within 2 hours during store hours).",
  })
  if (!p.inStock) {
    qa.push({
      question: "When will this be back in stock?",
      answer:
        "This item is currently on backorder with our supplier. Reship customers get priority when stock arrives — sign up and we'll ship it as soon as it lands.",
    })
  }
  return qa.slice(0, 4)
}

export async function loadPdpData(slug: string): Promise<PdpData | null> {
  // The PDP route resolves the slug in BOTH generateMetadata and the page
  // component — without this wrapper the legacy fallback ran twice per
  // view. Cached 5min with SWR (lib/cache): rejections are never cached,
  // and a stale entry keeps serving last-good while a refresh runs — so a
  // failed load surfaces as a thrown error on a cold key and as last-good
  // data on a warm one, never as a fabricated "no such product". (The old
  // shape raced the load against an 8s timer and caught the rejection to
  // null, which callers read as "missing" — a DB slowdown became a 404.)
  // No timeout race: statement costs are bounded at the pg layer (lib/pg
  // query_timeout; statement timeouts are not retried), and the tracked
  // loader below reports the failure verdict itself.
  return loadPdpShared(slug)
}

// THE one PDP load (perf root-cause fix, 2026-10-24): generateMetadata
// enters through loadPdpData and the page through loadPdpDataResult —
// but only the metadata twin was cached, so every cold render ran the
// full ~10-query tracked load TWICE, the second time deliberately
// bypassing this wrapper. Both doors now share this single cached
// promise: one cold load per slug per 5 minutes, total. The verdict
// contract is unchanged — "error" still throws out of the loader (a
// rejection is never cached, and the result-shaped door converts it
// back to the error verdict), and "missing" caches as null exactly
// as loadPdpData always did.
async function loadPdpShared(slug: string): Promise<PdpData | null> {
  return cached(`pdp:${slug.toLowerCase()}`, 300_000, async () => {
    const r = await loadPdpDataUncachedTracked(slug)
    if (r.status === "ok") return r.data
    if (r.status === "missing") return null
    throw new Error(`[pdp] product load failed for ${slug}`)
  });
}

// "missing" and "failed" are DIFFERENT outcomes (Jaizon 2026-10-21: valid
// product URLs rendered the Oops/wrong-page). The old loader collapsed a
// transient DB failure into null, the route read null as "no such product",
// called notFound(), and ISR cached the 404 page for 24h under a 200. The
// tracked loader reports the failure so the route can throw instead — an
// errored render is never cached as the page.
export type PdpLoadResult =
  | { status: "ok"; data: PdpData }
  | { status: "missing" }
  | { status: "error" }

export async function loadPdpDataResult(slug: string): Promise<PdpLoadResult> {
  // No ceiling race (a 20s timer used to resolve { status: "error" } while
  // the queries kept running): the verdict is only trustworthy if the
  // load actually finishes — the timer converted "slow" into "failed" and
  // discarded the completed render's work. Costs are bounded per
  // statement at the pg layer; the tracked loader reports missing vs
  // error itself, and an unexpected throw converts to the error verdict
  // here so the route can throw instead of caching anything.
  // The load itself is the SHARED cached one (loadPdpShared): this door
  // no longer runs a second, uncached copy of the tracked load beside
  // generateMetadata's — the error verdict comes from the shared
  // loader's throw, which cached() never stores.
  try {
    const data = await loadPdpShared(slug)
    return data ? { status: "ok", data } : { status: "missing" }
  } catch (err) {
    console.error("[pdp] loadPdpDataResult failed:", err instanceof Error ? err.message : String(err))
    return { status: "error" }
  }
}

async function loadPdpDataUncachedTracked(slug: string): Promise<PdpLoadResult> {
  try {
    const clean = slug.trim().toLowerCase()
    if (!clean) return { status: "missing" }
    let sawError = false

    // 1 — ENTERPRISE catalog. STRICT lookup: the lenient
    // getCatalogProductBySlug reads every DB failure as "no such
    // product" (withPg swallows errors into null), which collapsed
    // transient failures into a cached-404 "missing" verdict. The
    // strict twin throws; the catch below turns that into the "error"
    // verdict this loader was built to report.
    const legacy = await getCatalogProductBySlugStrict(clean).catch((err) => {
      sawError = true
      console.error("[pdp] getCatalogProductBySlugStrict failed:", err)
      return null
    })
    if (legacy) {
      try {
        return { status: "ok", data: await mapLegacyToPdp(legacy, clean) }
      } catch (err) {
        sawError = true
        console.error("[pdp] mapLegacyToPdp failed:", err)
      }
    }

    // 2 — slug normalization fallback (e.g. trailing hashes or codes):
    // retry the SAME enterprise lookup with the suffix stripped. (This
    // retry used to target the feed catalog via getTaxPdpData; that
    // catalog's tables were dropped in the migration, so the feed leg
    // threw on every miss and converted true 404s into "error"
    // verdicts. The enterprise catalog is the only catalog now.)
    if (clean.includes("-")) {
      const stripped = clean.replace(/-[a-z0-9]{4,8}$/, "")
      if (stripped && stripped !== clean) {
        const legacyStripped = await getCatalogProductBySlugStrict(stripped).catch((err) => {
          // A failed fallback read must not certify the original slug
          // as missing — record it so the verdict is "error".
          sawError = true
          console.error("[pdp] stripped-slug fallback failed:", err)
          return null
        })
        if (legacyStripped) {
          try {
            return { status: "ok", data: await mapLegacyToPdp(legacyStripped, stripped) }
          } catch (err) {
            sawError = true
            console.error("[pdp] mapLegacyToPdp (stripped slug) failed:", err)
          }
        }
      }
    }

    return sawError ? { status: "error" } : { status: "missing" }
  } catch (err) {
    console.error("[pdp] loadPdpDataUncachedTracked failed:", err)
    return { status: "error" }
  }
}


const toMini = (i: EntGridItem): MiniRec => ({
  id: i.id, slug: i.slug, name: i.name, brand: i.brand, image: i.image,
  shortDescription: i.shortDescription, priceCents: i.priceCents,
  compareAtPriceCents: i.compareAtPriceCents,
  isBestseller: i.isBestseller, isOnSale: i.isOnSale, isNew: i.isNew,
  inStock: i.inStock,
})

type Scores = { trending: Map<string, number>; best: Map<string, number>; coViewed: Map<string, number>; coBought: Map<string, number> }

/** The GLOBAL half of the behaviour scores (trending + best sellers):
 * identical for every product, yet the single-query shape recomputed
 * it — a full 60-day analytics_events scan — inside every cold PDP
 * load. Cached 10 minutes (perf root-cause fix, 2026-10-24): these are
 * merchandising ranking signals, and ten minutes of staleness changes
 * no decision they feed. The durable fix is the precomputed rollup
 * (staged with the retention work — it needs a table); this split is
 * the code-only step that stops the bleeding today. Consumers only
 * READ these maps (byScore), so sharing the cached instance is safe. */
async function globalBehaviorScores(): Promise<{ trending: Map<string, number>; best: Map<string, number> }> {
  const out = { trending: new Map<string, number>(), best: new Map<string, number>() }
  const rows = await pgQuery<{ kind: string; item: string; n: string }>(
    `WITH ev AS (
       SELECT e.event_name, e.created_at, it->>'item_id' AS item
       FROM analytics_events e, jsonb_array_elements(CASE WHEN jsonb_typeof(e.event_data->'items') = 'array' THEN e.event_data->'items' ELSE '[]'::jsonb END) it
       WHERE e.created_at > now() - interval '60 days'
         AND e.event_name IN ('view_item','add_to_cart','purchase') AND it->>'item_id' IS NOT NULL)
     SELECT 'trending' AS kind, item, count(*)::text AS n FROM ev
       WHERE event_name IN ('view_item','add_to_cart') AND created_at > now() - interval '14 days' GROUP BY item
     UNION ALL
     SELECT 'best', item, sum(CASE event_name WHEN 'purchase' THEN 5 WHEN 'add_to_cart' THEN 2 ELSE 0 END)::text FROM ev GROUP BY item`,
  )
  for (const r of rows) {
    const n = Number(r.n)
    if (n > 0) (out[r.kind as "trending" | "best"]).set(r.item, n)
  }
  return out
}

/** Real shopper behaviour from the first-party analytics_events log (last 60 days). Empty maps until traffic exists. */
async function behaviorScores(selfId: string): Promise<Scores> {
  const [global, pairRows] = await Promise.all([
    cached("pdp:behavior-global", 600_000, globalBehaviorScores),
    pgQuery<{ kind: string; item: string; n: string }>(
      `WITH ev AS (
         SELECT e.event_name, e.session_id, it->>'item_id' AS item
         FROM analytics_events e, jsonb_array_elements(CASE WHEN jsonb_typeof(e.event_data->'items') = 'array' THEN e.event_data->'items' ELSE '[]'::jsonb END) it
         WHERE e.created_at > now() - interval '60 days'
           AND e.event_name IN ('view_item','add_to_cart','purchase') AND it->>'item_id' IS NOT NULL)
       SELECT 'coViewed' AS kind, b.item, count(DISTINCT b.session_id)::text AS n FROM ev a JOIN ev b ON a.session_id = b.session_id AND a.session_id <> ''
         WHERE a.item = $1 AND b.item <> $1 AND a.event_name = 'view_item' AND b.event_name = 'view_item' GROUP BY b.item
       UNION ALL
       SELECT 'coBought', b.item, count(DISTINCT b.session_id)::text FROM ev a JOIN ev b ON a.session_id = b.session_id AND a.session_id <> ''
         WHERE a.item = $1 AND b.item <> $1 AND a.event_name IN ('add_to_cart','purchase') AND b.event_name IN ('add_to_cart','purchase') GROUP BY b.item`,
      [selfId],
    ),
  ])
  const out: Scores = { trending: global.trending, best: global.best, coViewed: new Map(), coBought: new Map() }
  for (const r of pairRows) {
    const n = Number(r.n)
    if (n > 0) out[r.kind as "coViewed" | "coBought"].set(r.item, n)
  }
  return out
}

/** Highest behaviour score first; items without data keep their original order after the scored ones. */
const byScore = (pool: EntGridItem[], m: Map<string, number>) =>
  m.size ? pool.slice().sort((a, b) => (m.get(b.id) ?? 0) - (m.get(a.id) ?? 0)) : pool

/** Breadcrumb, pet kind and the five merchandising rails for an enterprise product. */
async function enterpriseMerch(selfId: string, nodeIds: string[], brand: string | null) {
  const empty = { breadcrumb: [{ name: "Shop", path: "/shop" }], petKind: null as string | null, alsoBought: [] as MiniRec[], alsoViewed: [] as MiniRec[], bestSellersForPet: [] as MiniRec[], trending: [] as MiniRec[], mayLike: [] as MiniRec[] }
  if (!nodeIds[0]) return empty
  try {
    const chain = await pgQuery<{ id: string; name: string; slug: string; d: number }>(
      `WITH RECURSIVE a AS (
         SELECT id, parent_id, name, slug, 0 AS d FROM taxonomy_nodes WHERE id = $1
         UNION ALL SELECT n.id, n.parent_id, n.name, n.slug, a.d + 1 FROM taxonomy_nodes n JOIN a ON n.id = a.parent_id)
       SELECT id, name, slug, d FROM a ORDER BY d DESC`,
      [nodeIds[0]],
    )
    if (!chain.length) return empty
    const crumbs: PdpData["breadcrumb"] = [{ name: "Shop", path: "/shop" }]
    const slugs: string[] = []
    let last = ""
    for (const n of chain) {
      if (n.name === last) continue
      last = n.name
      slugs.push(n.slug)
      crumbs.push({ name: n.name, path: `/shop/${slugs.join("/")}` })
    }
    const root = chain[0]
    const petKind = root.name.replace(/\s+supplies$/i, "")
    const animalScope = await subtreeNodeIds(root.id)
    // Behaviour scores depend only on selfId — fetch them WITH the pools,
    // not after them.
    const [near, wide, scores] = await Promise.all([
      queryEnterpriseTaxProducts({ nodeIds: nodeIds.slice(0, 1), perPage: 24 }),
      queryEnterpriseTaxProducts({ nodeIds: animalScope, perPage: 36 }),
      behaviorScores(selfId),
    ])
    const used = new Set<string>([selfId])
    const take = (pool: EntGridItem[], n: number, pred?: (i: EntGridItem) => boolean) => {
      const out: MiniRec[] = []
      for (const i of pool) {
        if (out.length >= n) break
        if (used.has(i.id) || !i.image || (pred && !pred(i))) continue
        used.add(i.id)
        out.push(toMini(i))
      }
      return out
    }
    const sameBrand = (i: EntGridItem) => !!brand && i.brand === brand
    const pool = [...near.items, ...wide.items]
    const alsoBought = take(byScore(pool, scores.coBought).filter((i) => scores.coBought.has(i.id)), 6)
      .concat(take(near.items, 6, sameBrand), take(near.items, 6))
    const bestSellersForPet = take(byScore(wide.items, scores.best).filter((i) => scores.best.has(i.id)), 6)
      .concat(take(wide.items.filter((i) => i.isBestseller || i.isSalonFavorite), 6), take(wide.items, 6))
    const merch = {
      breadcrumb: crumbs,
      petKind,
      alsoBought: alsoBought.slice(0, 6),
      mayLike: take(near.items, 6).concat(take(wide.items, 6)).slice(0, 6),
      bestSellersForPet: bestSellersForPet.slice(0, 6),
      trending: take(byScore(wide.items, scores.trending).filter((i) => scores.trending.has(i.id)), 6).concat(take(wide.items.slice().reverse(), 6)).slice(0, 6),
      alsoViewed: take(byScore(pool, scores.coViewed).filter((i) => scores.coViewed.has(i.id)), 6).concat(take(wide.items, 6)).slice(0, 6),
    }
    // Sold-by for every rail item in one bulk read (lib/sellers/sold-by);
    // the PDP rails render it under each card's brand line. Items with no
    // attributable seller carry the Pawz Shop house line.
    const railItems = [
      ...merch.alsoBought,
      ...merch.mayLike,
      ...merch.bestSellersForPet,
      ...merch.trending,
      ...merch.alsoViewed,
    ]
    const soldByMap = await loadSoldByForItems(railItems.map((i) => i.id))
    for (const item of railItems) {
      item.soldBy = soldByMap.get(item.id) ?? soldByAttribution([])
    }
    return merch
  } catch (err) {
    // Merchandising enrichment only (breadcrumb + rails) — the product
    // itself loads outside this helper and its failures surface through
    // the tracked loader. The fallback breadcrumb is the true shop root
    // and empty rails render as no rails; the failure is logged so the
    // degradation is observable rather than silent.
    console.error("[pdp] enterpriseMerch failed:", err instanceof Error ? err.message : String(err))
    return empty
  }
}

async function mapLegacyToPdp(legacy: NonNullable<Awaited<ReturnType<typeof getCatalogProductBySlug>>>, slug: string): Promise<PdpData> {
  // The three legs below are independent — run them concurrently. The old
  // shape awaited them strictly in sequence (scoped reviews fetch, then
  // merchandising, then variants), stacking every round trip onto the
  // cold-render critical path.
  const [ownReviews, merch, variantRows] = await Promise.all([
    // Scoped to THIS product in the database. The old code listed the
    // WHOLE product_reviews table and filtered in JS on every render.
    // No catch: a failed reviews read must surface through the tracked
    // loader's error verdict, not render as a product with zero reviews.
    repo.listWhere("product_reviews", `productId=eq.${legacy.id}`),
    enterpriseMerch(String(legacy.id), legacy.taxonomyNodeIds ?? [], legacy.brand ?? null),
    // Fetch variants for CJ products (grouped by cj_pid)
    // This populates the variant selector in the buy box (color/size options)
    legacy.cjPid
      ? getProductVariantsByCjPid(legacy.cjPid)
      : Promise.resolve([]),
  ])
  // ID-SPACE BRIDGE (2026-10-24): the published review corpus hangs on
  // commerce_products ids — the table /api/shop/reviews validates and
  // the moderation queue works — while this loader keys reviews by
  // the catalog item id. The same product exists in both tables under
  // the same slug (verified live for all 8 reviewed products), so the
  // twin's reviews merge in here; without the bridge the PDP review
  // panel renders empty for exactly the products that have reviews.
  // The twin leg is additive: its failure degrades to the catalog-id
  // set, never to a failed product load.
  let twinReviews: Record<string, unknown>[] = []
  try {
    const twins = await repo.listWhere(
      "products",
      `slug=eq.${encodeURIComponent(String(legacy.slug ?? slug))}`,
    )
    const twinId = twins[0]?.id ? String(twins[0].id) : null
    if (twinId && twinId !== String(legacy.id)) {
      twinReviews = (await repo.listWhere(
        "product_reviews",
        `productId=eq.${twinId}`,
      )) as Record<string, unknown>[]
    }
  } catch (err) {
    console.error("[pdp] review twin merge failed:", err instanceof Error ? err.message : String(err))
  }
  const allReviews = [...(ownReviews as Record<string, unknown>[]), ...twinReviews]
  const reviews: PdpReview[] = allReviews
    .filter((r, i, arr) => arr.findIndex((x) => String(x.id) === String(r.id)) === i)
    .filter((r) => r.visible)
    .sort((a, b) => new Date(String(b.createdAt ?? 0)).getTime() - new Date(String(a.createdAt ?? 0)).getTime())
    .slice(0, 6)
    .map((r) => ({
      id: String(r.id),
      author: String(r.author ?? "Pet parent"),
      rating: Number(r.rating) || 0,
      title: (r.title as string) ?? null,
      body: (r.body as string) ?? null,
      createdAt: (r.createdAt as string) ?? null,
      verified: r.verified !== false,
    }))
  const avg = reviews.length > 0 ? reviews.reduce((s, r) => s + r.rating, 0) / reviews.length : null

  const alsoBought = merch.alsoBought
  const alsoViewed = merch.alsoViewed

  // CJ variants are option values of THIS listing, but each one IS its
  // own catalog record: it carries its own id (the add-to-bag / checkout
  // target), its own slug, price, image and stock state. Non-canonical
  // records are inactive as standalone listings by design, so the plain
  // checkout bridges (which require an active listing) cannot resolve
  // them — checkout-lines carries a dedicated family-variant bridge that
  // resolves a variant record at its OWN price when its family has a
  // live canonical listing. isCurrent marks the record this PDP resolved
  // to (the family's one active listing) — NOT the row's standalone
  // `active` flag.
  const ownVariants: PdpData["ownVariants"] = variantRows.map((v) => ({
    productId: v.id,
    slug: v.slug ?? String(legacy.slug ?? slug),
    label: v.label,
    priceCents: v.priceCents,
    image: v.image,
    inStock: v.inStock,
    isCurrent: v.id === String(legacy.id),
    stockQuantity: v.stockQuantity,
    attributes: v.attributes,
  }))

  return {
    id: String(legacy.id),
    source: "legacy",
    slug: String(legacy.slug ?? slug),
    name: legacy.name,
    brand: legacy.brand ?? null,
    brandId: legacy.brandId ?? null,
    shortDescription: legacy.shortDescription ?? null,
    description: legacy.description ?? null,
    ingredients: (legacy.ingredients as string) ?? null,
    directions: (legacy.directions as string) ?? null,
    warranty: (legacy.warranty as string) ?? null,
    specifications: (legacy.specs as string) ?? null,
    priceCents: legacy.priceCents ?? null,
    compareAtPriceCents: legacy.compareAtPriceCents ?? null,
    isOnSale: legacy.isOnSale,
    isNew: legacy.isNew || legacy.badge === "NEW",
    isBestseller: legacy.isBestseller || legacy.badge === "BEST SELLER",
    // Dropship model: no inventory tracking until opening stock lands, so
    // items are purchasable by default (mirrors the grid's variant-attribute
    // default in_stock = true).
    inStock: true,
    // Quantity shown to the buy box: the supplier's own count when the
    // CJ sync has captured one; else owned-stock only when positive;
    // else null (unknown). The movement sum is 0 for every dropship
    // item, and passing it as a quantity disabled buying storewide.
    stockQuantity: legacy.supplierStock ?? (legacy.stock > 0 ? legacy.stock : null),
    ratingAvg: avg != null ? Math.round(avg * 10) / 10 : null,
    ratingCount: reviews.length,
    reviews,
    media: (legacy.media ?? []).map((m) => ({
      url: String(m.url),
      alt: (m as { altText?: string | null }).altText ?? null,
      type: (m as { mediaType?: string | null }).mediaType ?? null,
    })),
    breadcrumb: merch.breadcrumb,
    petKind: merch.petKind,
    ownVariants,
    siblingOptions: [],
    frequentlyBoughtTogether: alsoBought.filter((m) => m.priceCents != null).slice(0, 2),
    alsoBought: alsoBought.slice(0, 6),
    alsoViewed: alsoViewed.slice(0, 6),
    bestSellersForPet: merch.bestSellersForPet,
    trending: merch.trending,
    mayLike: merch.mayLike,
    articles: [],
    qa: composeLegacyQa({
      name: legacy.name,
      brand: legacy.brand ?? null,
      specifications: (legacy.specs as string) ?? null,
      directions: (legacy.directions as string) ?? null,
      warranty: (legacy.warranty as string) ?? null,
      // Mirror the buy box truth above (dropship default purchasable);
      // the movement-ledger stock is 0 for every dropship item and made
      // every PDP claim "backorder" in its FAQ while selling the item.
      inStock: true,
    }),
    reship: { firstOrderPct: 35, firstOrderCapCents: 2000, ongoingPct: 5 },
  }
}
