import type { Metadata } from "next"
import { permanentRedirect, notFound } from "next/navigation"
import { SeoPageTemplate } from "@/components/seopages/SeoPageTemplate"
import { getAllSlugs, getGuideDataBySlug, getProductCategoryPaths } from "@/lib/pawzsly-u/taxonomy-data"
import { applyWrittenGuideBody } from "@/lib/seopages/written-guides"
import { getCatalogEntries } from "@/lib/seopages/catalog"
import type { GuidePageData, ShopProductCard, SiblingArticle } from "@/lib/seopages/types"
import { SITE_URL } from "@/lib/site-url"
import { getUnifiedBlogTree, MARKET_NODE_MAP, UNIFIED_SUB_SLUGS, type UnifiedTreeNode } from "@/lib/taxonomy/unified"
import { resolveUnifiedMarketScope } from "@/lib/shop/market-data"
import { resolveTaxPath, queryTaxProducts } from "@/lib/shop/taxonomy-db"
import { productUrl } from "@/lib/shop/product-url"
import { formatCents } from "@/lib/shop/catalog"

type PageProps = { params: Promise<{ slug: string[] }> }

const KNOWN_SINGLE_SLUGS = new Set(getAllSlugs())
const KNOWN_CATEGORY_PATHS = new Set(getProductCategoryPaths())

function isKnownPath(slug: string[]) {
  return slug.length === 1
    ? KNOWN_SINGLE_SLUGS.has(slug[0]) || slug[0] === "bowls-dishes"
    : KNOWN_CATEGORY_PATHS.has(`/${slug.join("/")}`)
}

// Resolves the article for a path, or null when the path matches
// nothing in the library — the callers serve the search home for the
// path's words then (owner doctrine 2026-10-22: no 404 pages). The
// two retired section roots still 308 to the library home (a true
// move to a canonical address, per the same doctrine).
async function sourceData(params: PageProps["params"]): Promise<GuidePageData | null> {
  const { slug } = await params
  if (slug.length === 1 && (slug[0] === "guides" || slug[0] === "dog-breeds")) {
    permanentRedirect("/pet-education")
  }
  if (!slug.length || !isKnownPath(slug)) return null
  const resolved = getGuideDataBySlug(slug[slug.length - 1], slug)
  if (!resolved) return null
  // Guide topics with a written SEO body render that body as the article;
  // everything else (the other guides, all category pages) is unchanged.
  const data = slug.length === 1 ? applyWrittenGuideBody(resolved, slug[0]) : resolved
  const path = `/pet-education${data.path}`
  return { ...data, path, canonicalUrl: `${SITE_URL}${path}` } satisfies GuidePageData
}

// No build-time prerendering (Redesign branch, Oct 21): this route's
// static params walked the entire taxonomy tree (~1,700 static pages
// per build across the app), and any slow-DB build died on export
// timeouts. Pages render on first visit and cache via ISR — the
// products/[slug] pattern.
export const dynamicParams = true
export const revalidate = 86400

export async function generateStaticParams() {
  return []
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const data = await sourceData(params)
  if (!data) {
    // No such article. Owner ruling 2026-10-23 (revokes the 2026-10-22 no-404 doctrine): an address that matches nothing is GONE - a true 404. No search page served in its place, no redirect.
    return {
      title: "Page not found | All About Pawz",
      robots: { index: false, follow: false },
    }
  }
  return {
    title: data.metaTitle,
    description: data.metaDescription,
    alternates: { canonical: data.canonicalUrl },
    openGraph: {
      title: data.metaTitle,
      description: data.metaDescription,
      url: data.canonicalUrl,
      images: [{ url: data.heroImageUrl, width: 1200, height: 675, alt: data.heroImageAlt }],
      type: "article",
    },
  }
}

// ---------------------------------------------------------------------------
// "Shop this guide" — REAL marketplace products (photos, live prices) scoped
// by the article's place in the SAME unified taxonomy the shop sidebar uses.
//
// Scope resolution mirrors the /shop hubs exactly:
//   • species article roots (fish/bird/reptile/small-animal) → the live
//     animal's recursive subtree (resolveTaxPath, the /shop/<animal> resolver)
//   • functional categories → resolveUnifiedMarketScope([<category>, <sub>]),
//     which unions the MARKET_NODE_MAP live nodes across dog + cat
//   • single-segment guides map through their pillar (the GUIDE's taxonomy)
//
// Fail-soft everywhere: no scope or no products ⇒ empty array ⇒ the template
// keeps the static relatedProducts rail (no crash, never a dead rail).
// ---------------------------------------------------------------------------

/** Blog species roots (route slugs) → live animal slug (/shop/<animal> key). */
const SPECIES_ANIMAL: Record<string, string> = {
  "fish-and-aquatics": "fish",
  bird: "bird",
  reptile: "reptile",
  "small-animal": "small-animal",
}

/** Category roots without their own MARKET_NODE_MAP entry → nearest sub. */
const ROOT_MARKET_SUB: Record<string, string> = {
  "grooming-at-home": "grooming-essentials",
}

/** Editorial guide pillars → the unified sub their products live under. */
const PILLAR_MARKET_SUB: Record<string, string> = {
  Grooming: "grooming-essentials",
  "Health & Wellness": "wellness",
}

/** Deepest unified-sub ancestor of an article whose slug carries a live
 *  marketplace scope (MARKET_NODE_MAP keys = the functional sub slugs). */
function marketSubForArticle(tree: UnifiedTreeNode[], articleHref: string): string | null {
  let found: string | null = null
  const walk = (nodes: UnifiedTreeNode[], subs: string[]) => {
    if (found !== null) return
    for (const node of nodes) {
      const next = [...subs]
      if (node.href && !node.href.startsWith("/pet-education?category=")) {
        const slug = node.href.slice("/pet-education/".length)
        if (MARKET_NODE_MAP[slug]) next.push(slug)
      }
      if (node.href === articleHref) {
        found = next[next.length - 1] ?? null
        return
      }
      if (node.children?.length) walk(node.children, next)
      if (found !== null) return
    }
  }
  walk(tree, [])
  return found
}

/** Unified sub slug → its top-level category slug (resolveUnifiedMarketScope's shape). */
function categoryOfSub(subSlug: string): string | null {
  for (const [category, subs] of Object.entries(UNIFIED_SUB_SLUGS)) {
    if (subs.includes(subSlug)) return category
  }
  return null
}

async function scopeNodeIdsFor(slug: string[], data: GuidePageData): Promise<string[]> {
  const rootSlug = slug[0] ?? ""

  // 1. Species roots — the live animal aisle (recursive subtree scope).
  const animal = SPECIES_ANIMAL[rootSlug]
  if (animal) {
    const resolved = await resolveTaxPath([animal]).catch(() => null)
    return resolved?.nodeIds ?? []
  }

  // 2. The article's own category (category pages + the distributed
  //    buying-guide articles that nest under their true sub-category).
  //    Legacy alias routes (e.g. /pet-education/bowls-dishes) resolve their true
  //    category path from data.path, so the tree-walk finds that too.
  const articleHref = `/pet-education/${slug.join("/")}`
  const resolvedHref = data.path.startsWith("/pet-education/") ? data.path : articleHref
  const sub =
    marketSubForArticle(getUnifiedBlogTree(), articleHref) ??
    (resolvedHref !== articleHref ? marketSubForArticle(getUnifiedBlogTree(), resolvedHref) : null) ??
    ROOT_MARKET_SUB[rootSlug] ??
    (data.pillar === "Nutrition" && articleHref.includes("treat") ? "treats" : null) ??
    PILLAR_MARKET_SUB[data.pillar] ??
    null
  if (sub) {
    const category = categoryOfSub(sub)
    if (!category) return []
    const scope = await resolveUnifiedMarketScope([category, sub]).catch(() => null)
    return scope?.nodeIds ?? []
  }

  // 3. Nutrition guides (diet finders, comparisons, breed nutrition) shop the
  //    Nutrition & Feeding hub aisle (feeding-and-watering ∪ treats).
  if (data.pillar === "Nutrition") {
    const scope = await resolveUnifiedMarketScope(["nutrition-and-feeding"]).catch(() => null)
    return scope?.nodeIds ?? []
  }

  // 4. Starter checklists (Buying Guides pillar) shop the whole Gear aisle.
  if (data.pillar === "Buying Guides") {
    const scope = await resolveUnifiedMarketScope(["gear-apparel-and-furniture"]).catch(() => null)
    return scope?.nodeIds ?? []
  }

  // Local Mid-South city pages and anything unmapped: no live scope — the
  // template keeps its static relatedProducts rail.
  return []
}

/** Fetch up to 4 in-scope products WITH photos (rating preferred). */
async function fetchShopProducts(nodeIds: string[]): Promise<ShopProductCard[]> {
  if (nodeIds.length === 0) return []
  const result = await queryTaxProducts({ nodeIds, page: 1, perPage: 12, sort: "top-rated" }).catch(() => null)
  if (!result) return []
  const withImages = result.items.filter((p) => p.image && p.slug)
  const ranked = [...withImages].sort(
    (a, b) => (b.ratingAvg ?? 0) - (a.ratingAvg ?? 0) || b.ratingCount - a.ratingCount,
  )
  const picks = ranked.slice(0, 4)
  const urls = await Promise.all(picks.map((p) => productUrl(p.slug).catch(() => `/products/${p.slug}`)))
  return picks.map((product, i) => ({
    id: product.id,
    title: product.name,
    handle: product.slug,
    image: product.image as string,
    priceCents: product.priceCents,
    price: product.priceCents != null ? formatCents(product.priceCents) : "",
    rating: { avg: product.ratingAvg ?? 0, count: product.ratingCount },
    // Assigned taxonomy category from the grid loader — never the brand.
    category: product.category,
    url: urls[i],
  }))
}

// ---------------------------------------------------------------------------
// Keep reading — prev/next siblings in CATALOG order (wraps at the ends).
// ---------------------------------------------------------------------------

function siblingArticles(routePath: string, dataPath: string): {
  prev: SiblingArticle | null
  next: SiblingArticle | null
  entryImage?: string
} {
  const entries = getCatalogEntries()
  const wanted = routePath.toLowerCase()
  let idx = entries.findIndex((e) => e.href.toLowerCase() === wanted)
  if (idx === -1) {
    // Legacy alias (e.g. /pet-education/bowls-dishes) → match by the resolved
    // category path (dataPath carries the /pet-education prefix by now).
    const alt = `/pet-education${dataPath.replace(/^\/pet-education(?=\/)/, "")}`.toLowerCase()
    idx = entries.findIndex((e) => e.href.toLowerCase() === alt)
  }
  if (idx === -1) return { prev: null, next: null }
  const prev = entries[(idx - 1 + entries.length) % entries.length]
  const next = entries[(idx + 1) % entries.length]
  return {
    prev: { title: prev.title, href: prev.href },
    next: { title: next.title, href: next.href },
    entryImage: entries[idx].image,
  }
}

export default async function PetEducationArticlePage({ params }: PageProps) {
  const { slug } = await params
  const data = await sourceData(params)
  // No such article or category path: no such page. Owner ruling 2026-10-23 (revokes the 2026-10-22 no-404 doctrine): an address that matches nothing is GONE - a true 404. No search page served in its place, no redirect.
  if (!data) notFound()
  const routePath = `/pet-education/${slug.join("/")}`

  const [shopProducts, siblings] = await Promise.all([
    scopeNodeIdsFor(slug, data).then(fetchShopProducts).catch(() => [] as ShopProductCard[]),
    Promise.resolve(siblingArticles(routePath, data.path)),
  ])

  return (
    <SeoPageTemplate
      data={data}
      shopProducts={shopProducts}
      prevArticle={siblings.prev}
      nextArticle={siblings.next}
      fallbackImage={siblings.entryImage}
    />
  )
}
