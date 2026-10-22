import Link from "next/link"
import { permanentRedirect } from "next/navigation"
import type { Metadata } from "next"
import { SearchHome, queryFromSegments } from "@/components/site/shop/search-home"

import { Plp } from "@/components/site/shop/plp"
import { MarketCategoryShell } from "@/components/site/market/MarketCategoryShell"
import { MarketCategoryHeader } from "@/components/site/market/category-header"
import { MarketShortcuts } from "@/components/site/market/MarketShortcuts"
import { ShopHero } from "@/components/site/shop/shop-hero"
import {
  getProducts,
  resolveCategory,
  resolveFlatAlias,
  MERCH_META,
  type MerchKey,
} from "@/lib/shop/catalog"
import { resolveTaxPath } from "@/lib/shop/taxonomy-db"
import { canonicalGroups } from "@/lib/shop/nav-groups"
import { SalonFavoritesCollection } from "@/components/site/shop/salon-favorites-collection"
import { SHOP_NAV_TAXONOMY } from "@/lib/shop-nav"
import { SITE_URL } from "@/lib/site-url"
import { findSeoCopy } from "@/lib/shop/seo-copy"
import { breadcrumbSchema } from "@/lib/business"
import { categoryImage } from "@/lib/shop/category-images"
import {
  resolveUnifiedMarketScope,
  getUnifiedMarketTree,
} from "@/lib/shop/market-data"
import { UNIFIED_SUB_SLUGS, UNIFIED_SUB_NAMES } from "@/lib/taxonomy/unified"

// ---------------------------------------------------------------------------
// /shop/[...slug] — the server-rendered category system (three templates),
// mapped to the MARKETPLACE design (Task 3, 2026-10-20):
//
//   /shop/dog                            → Template 1: animal landing
//   /shop/dog/grooming                   → Template 2: department PLP
//   /shop/dog/grooming/shampoos-…        → Template 3: focused subcategory PLP
//   /shop/new-arrivals, /shop/sale       → merchandising collections
//   /shop/collections/salon-favorites    → AA Picks curated collection
//   /shop/<legacy-catalog-path>          → legacy mini-catalog PLP
//
// EVERY page renders inside the market shell (utility bar + market header +
// streamlined footer — the SAME chrome /shop renders) with the market
// category header + the taxonomy sidebar (parents first, current category
// active/expanded) + the borderless market grid + the PDP quick-look.
//
// Every request is resolved on the server from the SQL taxonomy — category,
// subcategories, applicable filters, product query — then rendered. Filter
// URLs (?priceBucket=25-50&rating=4…) hit the same server-rendered page with
// the query resolved from the URL (filters carry forward via the existing
// URL-param system). Nothing is pre-generated per combination. Flat aliases
// (/shop/grooming) 301 to the canonical nested path, and legacy product
// URLs (/shop/<product-slug>) 301 to /products/<slug>.
// ---------------------------------------------------------------------------

export type CategoryPageProps = {
  params: Promise<{ slug: string[] }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

// First segments the live taxonomy can ever resolve: the animal roots
// plus their aliases (taxonomy-db ANIMAL_ALIASES). resolveTaxPath looks
// the first segment up in the taxonomy tree by slug and returns null
// for anything else — so for any other first segment the call is pure
// cost (the full tree + node-index SQL) with a foreordained answer.
// Unknown /shop/* URLs (dead links, bots, typos) skip it entirely and
// reach their 404 through the cheap resolvers only.
const ANIMAL_SEGMENTS = new Set([
  "dog",
  "cat",
  "fish",
  "bird",
  "reptile",
  "small-animal",
  "small-pet",
  "fish-aquatics",
])
type PageProps = CategoryPageProps

export async function categoryMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params

  // ---- LIVE taxonomy resolution (Supabase taxonomy_nodes — every animal,
  // department and subcategory in the feed tree) ----
  const resolved = ANIMAL_SEGMENTS.has(slug?.[0] ?? "")
    ? await resolveTaxPath(slug || [])
    : null
  const requestedPath = `/shop/${(slug || []).join("/")}`
  if (resolved) {
    if (resolved.notFound || (segmentsRedirect(resolved, slug || []))) return { title: "Search | All About Pawz", robots: { index: false, follow: true } }
    if (!resolved.group) {
      const a = resolved.animal
      const path = requestedPath
      const seo = findSeoCopy(path)
      return {
        title: seo?.title || `${a.name} in Memphis, TN | All About Pawz`,
        description: seo?.metaDescription || `Shop ${a.name.toLowerCase()} at All About Pawz Memphis — locally owned pet supply shop and grooming salon.`,
        alternates: { canonical: `${SITE_URL}${path}` },
      }
    }
    if (!resolved.sub) {
      const animalName = resolved.animal.name.replace(" Supplies", "")
      const path = requestedPath
      const seo = findSeoCopy(path)
      return {
        title: seo?.title || `${resolved.group.name} for ${animalName}s in Memphis, TN | All About Pawz`,
        description: seo?.metaDescription || `Shop ${resolved.group.name.toLowerCase()} at All About Pawz Memphis — locally owned pet supply shop. Browse categories and visit us at 699 Waring Rd.`,
        alternates: { canonical: `${SITE_URL}${path}` },
      }
    }
    const path = requestedPath
    const seo = findSeoCopy(path)
    return {
      title: seo?.title || `${resolved.sub.name} | All About Pawz – Memphis`,
      description: seo?.metaDescription || `Shop ${resolved.sub.name.toLowerCase()} at All About Pawz Memphis — locally owned pet supply shop and grooming salon.`,
      alternates: { canonical: `${SITE_URL}${path}` },
    }
  }

  // ---- Merchandising collections (legacy) ----
  const merch = merchKey(slug[0])
  if (merch) {
    return {
      title: `${MERCH_META[merch].displayName} — All About Pawz Shop`,
      description: MERCH_META[merch].blurb,
      alternates: { canonical: `${SITE_URL}/shop/${merch}` },
    }
  }
  // AA Picks · Salon Favorites — the owner-curated trust collection.
  if (slug[0] === "collections" && slug[1] === "salon-favorites") {
    return {
      title: "AA Picks — Salon Favorites | All About Pawz",
      description:
        "The products our groomers keep on the shelf and use on the table — hand-picked in Memphis. Shop the AA Picks salon-favorites curation.",
      alternates: { canonical: `${SITE_URL}/shop/collections/salon-favorites` },
    }
  }
  const resolvedLegacy = await resolveCategory(slug || [])
  if (!resolvedLegacy) return { title: "Shop — All About Pawz" }
  const title = resolvedLegacy.chain.map((c) => c.displayName).join(" — ")
  return {
    title: `${title} — All About Pawz Shop`,
    description:
      resolvedLegacy.node.children.length > 0
        ? `Shop ${resolvedLegacy.node.displayName} and ${resolvedLegacy.node.count} curated products at All About Pawz.`
        : `Shop ${resolvedLegacy.node.displayName} for dogs — groomer-approved quality from All About Pawz.`,
    // Filter/sort query variants consolidate onto the canonical category URL.
    alternates: { canonical: `${SITE_URL}${resolvedLegacy.node.path}` },
  }
}

// A taxonomy hit reached through an alias (canonicalPath) is only valid when
// the requested URL is one of the owner's spec-tree URLs; renamed/old slugs 404.
function segmentsRedirect(resolved: { canonicalPath: string | null }, segments: string[]) {
  return !!resolved.canonicalPath && !staticShopFallback(segments)
}

function merchKey(seg: string | undefined): MerchKey | null {
  if (seg === "new-arrivals" || seg === "sale") return seg
  return null
}

/** The per-animal live aisles under a unified sub route (the sub page's
 *  circle strip): e.g. /shop/grooming-and-hygiene/grooming-essentials →
 *  Dog Grooming (/shop/dog/grooming) + Cat Grooming & Bathing circles. */
async function unifiedLiveAisleItems(subPath: string): Promise<
  { label: string; href: string; image: string | null }[]
> {
  const tree = await getUnifiedMarketTree().catch(() => [])
  const key = subPath.replace(/^shop\//, "")
  for (const top of tree) {
    for (const sub of top.children ?? []) {
      if (sub.key === key) {
        return (sub.children ?? []).map((aisle) => ({
          label: aisle.label,
          href: aisle.href,
          image: categoryImage(aisle.href) ?? null,
        }))
      }
    }
  }
  return []
}

function staticShopFallback(segments: string[]) {
  const animalSlug = segments[0] === "small-animal" ? "small-pet" : segments[0]
  const animal = SHOP_NAV_TAXONOMY.find((candidate) => candidate.slug === animalSlug)
  if (!animal || segments.length > 3) return null
  if (segments.length === 1) return { kind: "animal" as const, animal }

  const dept = animal.departments.find((candidate) => candidate.slug === segments[1])
  if (!dept) return null
  if (segments.length === 2) return { kind: "department" as const, animal, dept }

  const findSubcategory = (nodes: typeof dept.subcategories): { slug: string; name: string } | null => {
    for (const node of nodes) {
      if (node.slug === segments[2]) return node
      const nested = node.children ? findSubcategory(node.children) : null
      if (nested) return nested
    }
    return null
  }
  const sub = findSubcategory(dept.subcategories)
  return sub ? { kind: "subcategory" as const, animal, dept, sub } : null
}

// ---------------------------------------------------------------------------
// Market page pieces
// ---------------------------------------------------------------------------

/** Circle items for a node's OWN children — the next taxonomy level (the
 *  L1→L4 drill-down: departments on animal pages, subcategories on
 *  department pages, L4 sub-subcategories on subcategory pages). Live
 *  counts filter empty aisles; the static fallback tree passes no counts so
 *  every child shows. */
function childShortcutItems(
  basePath: string,
  nodes: { slug: string; name: string; heroImageUrl?: string | null; productCount?: number | null }[],
) {
  return nodes
    .filter((n) => n.productCount == null || n.productCount > 0)
    .slice(0, 12)
    .map((n) => {
      const href = `${basePath}/${n.slug}`
      return {
        label: n.name,
        href,
        image: n.heroImageUrl ?? categoryImage(href) ?? null,
      }
    })
}

/** The market category header + the L1→L4 circle drill-down + the owner's
 *  ad slider + the market PLP, wrapped in the market shell — the shared body
 *  of every category page. The ad slider sits BELOW the categories (owner
 *  directive 2026-10-22) and scopes its product slides to this page's live
 *  node ids. */
function MarketCategoryPage({
  eyebrow,
  title,
  trail,
  count,
  blurb,
  seoPath,
  plp,
  shortcuts,
  heroNodeIds,
}: {
  eyebrow: string
  title: string
  trail: { name: string; path: string }[]
  count?: number | null
  blurb?: string | null
  /** findSeoCopy path — drives the hidden SEO <details> block. */
  seoPath: string
  plp: React.ReactNode
  shortcuts?: React.ReactNode
  /** Live taxonomy node ids for the ad slider's scoped product slides. */
  heroNodeIds?: string[]
}) {
  const seo = findSeoCopy(seoPath)
  const breadcrumb = breadcrumbSchema([
    { name: "Home", url: "/" },
    { name: "Shop", url: "/shop" },
    ...trail.map((c) => ({ name: c.name, url: c.path })),
  ])
  return (
    <MarketCategoryShell>
      <MarketCategoryHeader eyebrow={eyebrow} title={title} trail={trail} count={count} blurb={blurb} />
      <section className="content section market-section">
        <div className="container">{shortcuts}</div>
        {/* The owner's original ad slider — below the categories (2026-10-22:
            it replaces the duplicate in-grid search bar). */}
        <div className="market-hero-wrap">
          <ShopHero nodeIds={heroNodeIds ?? []} heading={`${title} deals`} />
        </div>
        <div className="container">{plp}</div>
      </section>
      {/* SEO block — hidden, machine-readable for crawlers only */}
      {seo && seo.copyParagraphs.length > 0 && (
        <details className="hidden">
          <summary>SEO copy + related searches</summary>
          {seo.copyParagraphs.map((p, i) => <p key={i}>{p}</p>)}
          {seo.relatedSearches.length > 0 && (
            <ul>{seo.relatedSearches.map((s, i) => <li key={i}><Link href={`/shop?q=${encodeURIComponent(s)}`}>{s}</Link></li>)}</ul>
          )}
          {seo.relatedGuides.length > 0 && (
            <ul>{seo.relatedGuides.map((g, i) => {
              const slug = g.split("/").pop() || g
              return <li key={i}><Link href={`/pawzsly-u/${slug}`}>{slug.replace(/-/g, " ")}</Link></li>
            })}</ul>
          )}
        </details>
      )}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumb) }} />
    </MarketCategoryShell>
  )
}

/** ItemList JSON-LD for a category's children (departments / subcategories). */
function itemListJsonLd(name: string, children: { name: string; path: string }[]) {
  if (children.length === 0) return null
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "ItemList",
          name,
          itemListElement: children.map((c, i) => ({
            "@type": "ListItem",
            position: i + 1,
            name: c.name,
            url: `${SITE_URL}${c.path}`,
          })),
        }),
      }}
    />
  )
}

/** The taxonomy-department PLP inside the market skin. */
function MarketTaxPlp({
  scopeNodeIds,
  rootId,
  path,
  title,
  animalLabel,
  searchParams,
}: {
  scopeNodeIds: string[]
  rootId: string
  path: string
  title: string
  animalLabel: string
  searchParams: Record<string, string | string[] | undefined>
}) {
  return (
    <Plp
      skin="market"
      scope={{ kind: "taxonomy", title, path, nodeIds: scopeNodeIds, rootId }}
      searchParams={searchParams}
      path={path}
      marketAnimal={animalLabel}
      scopeLabel={title}
      fallbackImage={categoryImage(path)}
    />
  )
}

// ---------------------------------------------------------------------------
// The view
// ---------------------------------------------------------------------------

export async function CategoryView({ params, searchParams }: PageProps) {
  const segments = (await params).slug || []
  const sp = await searchParams

  if (segments.length === 0) return <SearchHome query={queryFromSegments(segments)} />

  // The old /shop/category/... URL shape is retired. Like every
  // unmatched path it gets a home in place — the shop search for the
  // path's words (owner doctrine 2026-10-22: no 404 pages).
  if (segments[0] === "category") return <SearchHome query={queryFromSegments(segments)} />

  // ---- UNIFIED taxonomy routes (owner directive 2026-10-21) ----
  // /shop/<category> and /shop/<category>/<sub> — the cross-animal hubs of
  // the 7 unified top-level categories (the same taxonomy as the Pet
  // Education blog). The scope UNIONs the mapped live nodes across animals,
  // so /shop/grooming-and-hygiene/grooming-essentials carries every dog and
  // cat grooming product in one aisle.
  const unified = await resolveUnifiedMarketScope(segments)
  if (unified) {
    const path = `/shop/${segments.join("/")}`
    const catSlug = unified.category.slug
    const catName = unified.category.name
    const trail = unified.sub
      ? [
          { name: catName, path: `/shop/${catSlug}` },
          { name: unified.sub.name, path },
        ]
      : [{ name: catName, path }]
    // Circles — the category's sub-categories on hub pages; the per-animal
    // live aisles on sub pages (the next drill level).
    const shortcutItems: { label: string; href: string; image: string | null }[] = unified.sub
      ? await unifiedLiveAisleItems(segments.join("/"))
      : (UNIFIED_SUB_SLUGS[catSlug] ?? []).map((subSlug) => ({
          label: UNIFIED_SUB_NAMES[subSlug] ?? subSlug,
          href: `/shop/${catSlug}/${subSlug}`,
          image: categoryImage(`/shop/${catSlug}/${subSlug}`) ?? null,
        }))
    return (
      <>
        {itemListJsonLd(
          unified.title,
          shortcutItems.map((s) => ({ name: s.label, path: s.href })),
        )}
        <MarketCategoryPage
          eyebrow={`ALL ABOUT PAWZ / SHOP / ${catName.toUpperCase()}${unified.sub ? ` / ${unified.sub.name.toUpperCase()}` : ""}`}
          title={unified.title}
          trail={trail}
          count={unified.count}
          blurb={`Shop ${unified.title} for every animal at All About Pawz — the unified ${catName.toLowerCase()} aisle across the whole marketplace.`}
          seoPath={path}
          shortcuts={<MarketShortcuts items={shortcutItems} />}
          heroNodeIds={unified.nodeIds}
          plp={
            <Plp
              skin="market"
              scope={{ kind: "taxonomy", title: unified.title, path, nodeIds: unified.nodeIds, rootId: "" }}
              searchParams={sp}
              path={path}
              marketAnimal={null}
              scopeLabel={unified.title}
              fallbackImage={categoryImage(path)}
            />
          }
        />
      </>
    )
  }

  // ---- LIVE taxonomy resolution (Supabase taxonomy_nodes) ----
  // Every animal landing, department and subcategory in the feed tree —
  // fish/bird/reptile/small-animal (the 12/9/13/16 spec subcategories),
  // dog/cat departments and supplier-tree groups — resolves here. Legacy
  // slugs 301 to their canonical path; unknown segments under a known
  // animal serve the search home (owner doctrine 2026-10-22).
  const resolved = ANIMAL_SEGMENTS.has(segments[0] ?? "")
    ? await resolveTaxPath(segments)
    : null
  if (resolved) {
    // A legacy slug with a canonical path is a true move: forward
    // PERMANENTLY (308) to the canonical address — the behavior this
    // section's header comment always described ("Legacy slugs 301 to
    // their canonical path"); the code 404'd it instead. Checked
    // first: a resolution can carry both flags, and the canonical
    // address is the useful destination.
    if (segmentsRedirect(resolved, segments)) permanentRedirect(resolved.canonicalPath as string)
    // Unknown segment under a known animal: no dead end — the address
    // serves the shop search for the path's words (owner doctrine
    // 2026-10-22: no 404 pages).
    if (resolved.notFound) return <SearchHome query={queryFromSegments(segments)} />

    const animalName = resolved.animal.name.replace(" Supplies", "")
    const animalPath = `/shop/${resolved.animal.slug}`
    const animalLabel = animalName

    if (!resolved.group) {
      // ================= Template 1: animal landing (/shop/dog) =================
      const path = animalPath
      const seo = findSeoCopy(path)
      const groups = canonicalGroups(resolved.animal.groups)
      // L1 circles — this animal's next taxonomy level: its live groups
      // (rich taxonomies) or its single group's L3 subcategories (monolithic
      // taxonomies). Every page drills down (owner directive 2026-10-22).
      const shortcutItems =
        groups.length > 1
          ? childShortcutItems(animalPath, groups)
          : groups.length === 1
            ? childShortcutItems(`${animalPath}/${groups[0].slug}`, groups[0].subcategories)
            : []
      return (
        <>
          {itemListJsonLd(
            resolved.animal.name,
            groups.map((g) => ({ name: g.name, path: `${animalPath}/${g.slug}` })),
          )}
          <MarketCategoryPage
            eyebrow={`ALL ABOUT PAWZ / SHOP / ${animalName.toUpperCase()}`}
            title={seo?.h1 || animalName}
            trail={[{ name: animalName, path }]}
            count={resolved.animal.productCount}
            blurb={`Shop ${resolved.animal.name.toLowerCase()} at All About Pawz Memphis — selected for quality and everyday use.`}
            seoPath={path}
            shortcuts={<MarketShortcuts items={shortcutItems} />}
            heroNodeIds={resolved.nodeIds}
            plp={
              <MarketTaxPlp
                scopeNodeIds={resolved.nodeIds}
                rootId={resolved.animal.id}
                path={path}
                title={resolved.animal.name}
                animalLabel={animalLabel}
                searchParams={sp}
              />
            }
          />
        </>
      )
    }

    if (!resolved.sub) {
      // ================= Template 2: department (/shop/dog/food) =================
      const path = `${animalPath}/${resolved.group.slug}`
      const seo = findSeoCopy(path)
      // L2 circles — this department's subcategories (the drill into L3/L4).
      const shortcutItems = childShortcutItems(path, resolved.group.subcategories)
      return (
        <>
          {itemListJsonLd(
            resolved.group.name,
            resolved.group.subcategories.map((s) => ({
              name: s.name,
              path: `${path}/${s.slug}`,
            })),
          )}
          <MarketCategoryPage
            eyebrow={`ALL ABOUT PAWZ / SHOP / ${animalName.toUpperCase()} / ${resolved.group.name.toUpperCase()}`}
            title={seo?.h1 || resolved.group.name}
            trail={[
              { name: animalName, path: animalPath },
              { name: resolved.group.name, path },
            ]}
            count={resolved.group.productCount}
            blurb={`Shop ${resolved.group.name.toLowerCase()} for ${animalName.toLowerCase()}s at All About Pawz Memphis — focused picks, easy to refine.`}
            seoPath={path}
            shortcuts={<MarketShortcuts items={shortcutItems} />}
            heroNodeIds={resolved.nodeIds}
            plp={
              <MarketTaxPlp
                scopeNodeIds={resolved.nodeIds}
                rootId={resolved.group.id}
                path={path}
                title={resolved.group.name}
                animalLabel={animalLabel}
                searchParams={sp}
              />
            }
          />
        </>
      )
    }

    // ================= Template 3: subcategory (/shop/dog/food/dry-food) =================
    const deptPath = `${animalPath}/${resolved.group.slug}`
    const path = `${deptPath}/${resolved.sub.slug}`
    const seo = findSeoCopy(path)
    // L3 circles — this subcategory's L4 children when it has them (the
    // deepest drill), else its sibling subcategories (the same original
    // owner convention: the strip never goes empty).
    const l4Children = resolved.sub.children ?? []
    const shortcutItems =
      l4Children.length > 0
        ? childShortcutItems(path, l4Children)
        : childShortcutItems(
            deptPath,
            resolved.group.subcategories.filter((s) => s.slug !== resolved.sub!.slug),
          )
    return (
      <MarketCategoryPage
        eyebrow={`ALL ABOUT PAWZ / SHOP / ${animalName.toUpperCase()} / ${resolved.group.name.toUpperCase()} / ${resolved.sub.name.toUpperCase()}`}
        title={seo?.h1 || resolved.sub.name}
        trail={[
          { name: animalName, path: animalPath },
          { name: resolved.group.name, path: deptPath },
          { name: resolved.sub.name, path },
        ]}
        count={resolved.sub.productCount}
        blurb={`Shop ${resolved.sub.name.toLowerCase()} at All About Pawz Memphis, selected for quality and everyday use.`}
        seoPath={path}
        shortcuts={<MarketShortcuts items={shortcutItems} />}
        heroNodeIds={resolved.nodeIds}
        plp={
          <MarketTaxPlp
            scopeNodeIds={resolved.nodeIds}
            rootId={resolved.sub.id}
            path={path}
            title={resolved.sub.name}
            animalLabel={animalLabel}
            searchParams={sp}
          />
        }
      />
    )
  }

  const staticFallback = staticShopFallback(segments)
  if (staticFallback?.kind === "animal") {
    // Spec-tree animal without a live node — circles from the canonical
    // static tree (L1 → departments), the ad slider, then the catalog grid
    // scoped to the animal's landing (same scope the old template rendered).
    const animal = staticFallback.animal
    const animalName = animal.name.replace(" Supplies", "")
    const path = `/shop/${animal.slug}`
    return (
      <MarketCategoryPage
        eyebrow={`ALL ABOUT PAWZ / SHOP / ${animalName.toUpperCase()}`}
        title={animalName}
        trail={[{ name: animalName, path }]}
        seoPath={path}
        shortcuts={<MarketShortcuts items={childShortcutItems(path, animal.departments)} />}
        plp={
          <Plp
            skin="market"
            scope={{ kind: "all" }}
            searchParams={sp}
            path={path}
            marketAnimal={animalName}
            scopeLabel={animal.name}
          />
        }
      />
    )
  }
  if (staticFallback?.kind === "department") {
    const { animal, dept } = staticFallback
    const animalName = animal.name.replace(" Supplies", "")
    const path = `/shop/${animal.slug}/${dept.slug}`
    return (
      <MarketCategoryPage
        eyebrow={`ALL ABOUT PAWZ / SHOP / ${animalName.toUpperCase()} / ${dept.name.toUpperCase()}`}
        title={dept.name}
        trail={[
          { name: animalName, path: `/shop/${animal.slug}` },
          { name: dept.name, path },
        ]}
        seoPath={path}
        shortcuts={<MarketShortcuts items={childShortcutItems(path, dept.subcategories)} />}
        plp={
          <Plp
            skin="market"
            scope={{ kind: "all" }}
            searchParams={sp}
            path={path}
            marketAnimal={animalName}
            scopeLabel={dept.name}
          />
        }
      />
    )
  }
  if (staticFallback?.kind === "subcategory") {
    const { animal, dept, sub } = staticFallback
    const animalName = animal.name.replace(" Supplies", "")
    const path = `/shop/${animal.slug}/${dept.slug}/${sub.slug}`
    // L4 circles when the static sub has children, else sibling subs.
    const subChildren = (sub as { children?: { slug: string; name: string }[] }).children ?? []
    const shortcutItems =
      subChildren.length > 0
        ? childShortcutItems(path, subChildren)
        : childShortcutItems(
            `/shop/${animal.slug}/${dept.slug}`,
            dept.subcategories.filter((s) => s.slug !== sub.slug),
          )
    return (
      <MarketCategoryPage
        eyebrow={`ALL ABOUT PAWZ / SHOP / ${animalName.toUpperCase()} / ${dept.name.toUpperCase()} / ${sub.name.toUpperCase()}`}
        title={sub.name}
        trail={[
          { name: animalName, path: `/shop/${animal.slug}` },
          { name: dept.name, path: `/shop/${animal.slug}/${dept.slug}` },
          { name: sub.name, path },
        ]}
        seoPath={path}
        shortcuts={<MarketShortcuts items={shortcutItems} />}
        plp={
          <Plp
            skin="market"
            scope={{ kind: "all" }}
            searchParams={sp}
            path={path}
            marketAnimal={animalName}
            scopeLabel={sub.name}
          />
        }
      />
    )
  }

  // ---- Merchandising collections (legacy) ----
  const merch = merchKey(segments[0])
  if (merch && segments.length === 1) {
    const meta = MERCH_META[merch]
    return (
      <MarketCategoryPage
        eyebrow={`ALL ABOUT PAWZ / SHOP / ${meta.displayName.toUpperCase()}`}
        title={meta.displayName}
        trail={[{ name: meta.displayName, path: `/shop/${merch}` }]}
        blurb={meta.blurb}
        seoPath={`/shop/${merch}`}
        plp={
          <Plp
            skin="market"
            scope={{ kind: "merch", merch, title: meta.displayName, blurb: meta.blurb }}
            searchParams={sp}
            scopeLabel={meta.displayName}
          />
        }
      />
    )
  }

  // ---- AA Picks · Salon Favorites collection (owner-curated trust surface) ----
  if (segments[0] === "collections") {
    // The original picks slug follows the products to the canonical page.
    if (segments[1] === "all-about-pawz-picks") {
      permanentRedirect("/shop/collections/salon-favorites")
    }
    if (segments[1] === "salon-favorites" && segments.length === 2) {
      return (
        <MarketCategoryShell>
          {/* The collection renders its own curated body inside the market shell. */}
          <SalonFavoritesCollection />
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: JSON.stringify(
                breadcrumbSchema([
                  { name: "Home", url: "/" },
                  { name: "Shop", url: "/shop" },
                  { name: "AA Picks — Salon Favorites", url: "/shop/collections/salon-favorites" },
                ]),
              ),
            }}
          />
        </MarketCategoryShell>
      )
    }
  }

  // ---- Category resolution (server, per request) — legacy mini-catalog ----
  const resolvedLegacy = await resolveCategory(segments)

  if (!resolvedLegacy) {
    // Flat single-segment alias (/shop/grooming) → canonical nested
    // path: a true move, forwarded PERMANENTLY (308) — never a 307.
    if (segments.length === 1) {
      const alias = await resolveFlatAlias(segments[0])
      if (alias) permanentRedirect(alias)
      // Legacy product URL (/shop/pawz-signature-shampoo) → /products/<slug>:
      // the product's true home — a permanent (308) forward.
      const products = await getProducts()
      if (products.some((p) => p.slug === segments[0])) {
        permanentRedirect(`/products/${segments[0]}`)
      }
    }
    // Nothing resolved: the address serves the shop search for the
    // path's words in place (owner doctrine 2026-10-22: no 404 pages).
    return <SearchHome query={queryFromSegments(segments)} />
  }

  const { node, chain } = resolvedLegacy
  const categoryTrail = chain.map((c) => ({ name: c.displayName, path: c.path }))
  // Legacy tree children → the circle drill-down (owner convention: every
  // page shows its associated category circles).
  const legacyShortcuts =
    node.children.length > 0 ? (
      <MarketShortcuts
        items={node.children.map((c) => ({
          label: c.displayName,
          href: c.path,
          image: categoryImage(c.path) ?? null,
        }))}
      />
    ) : undefined
  const legacyPlp = (
    <Plp
      skin="market"
      scope={{ kind: "category", node }}
      searchParams={sp}
      scopeLabel={node.displayName}
    />
  )

  // ================= Template 1: parent landing (legacy) =================
  if (node.level === 0) {
    return (
      <MarketCategoryPage
        eyebrow={`ALL ABOUT PAWZ / SHOP / ${node.displayName.toUpperCase()}`}
        title={node.displayName}
        trail={categoryTrail}
        count={node.count}
        seoPath={node.path}
        shortcuts={legacyShortcuts}
        plp={legacyPlp}
      />
    )
  }

  // ================= Templates 2 + 3: legacy PLPs =================
  return (
    <MarketCategoryPage
      eyebrow={`ALL ABOUT PAWZ / SHOP / ${node.displayName.toUpperCase()}`}
      title={node.displayName}
      trail={categoryTrail}
      count={node.count}
      seoPath={node.path}
      shortcuts={legacyShortcuts}
      plp={legacyPlp}
    />
  )
}
