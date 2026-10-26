import Link from "next/link"
import { ChevronRight, ArrowRight, PawPrint, Plus } from "lucide-react"
import { SHOP_NAV_TAXONOMY, buildNavTreeFromTaxonomy, departmentPath, subcategoryPath, type ShopNavAnimal, type ShopNavDepartment } from "@/lib/shop-nav"
import { BUSINESS } from "@/lib/business"
import { SITE_URL } from "@/lib/site-url"
import { breadcrumbSchema } from "@/lib/business"
import { Plp } from "./plp"
import { CategoryCarousel } from "./category-carousel"
import { CategoryOrbit } from "./category-orbit"
import { ShopHero } from "./shop-hero"
import { findSeoCopy } from "@/lib/shop/seo-copy"
import { categoryPhotos } from "@/lib/shop/category-media"
import { categoryImage } from "@/lib/shop/category-images"

// ---------------------------------------------------------------------------
// Taxonomy page templates — Petco-style. NO narrative. NO sidebar on
// landing/department pages. The customer lands and immediately sees:
//   1. A single breadcrumb (Home / Shop / {animal} / {department})
//   2. The H1 (just the department name)
//   3. A promo banner — split-color (image LEFT, colored bg RIGHT with the
//      deal headline + code + Shop Now CTA). This is "what's on sale".
//   4. A horizontal carousel of category cards (image + title + ONE
//      sentence). This is "how to get there" — the user picks a leaf
//      category to drill into.
//
// ONLY the SubcategoryPage (the leaf — /shop/cat/food/dry-food) renders the
// Plp with the filter sidebar + product grid. That's where filtering makes
// sense: the customer is actually browsing products.
//
// The SEO copy (h1, metaDescription, relatedSearches, relatedGuides) lives
// in metadata + a hidden <details> block at the bottom for crawlers. It
// NEVER renders as a visible wall of text.
// ---------------------------------------------------------------------------


// --- Shared category-card horizontal carousel (scrollable sideways with
// chevron arrows on the edges — Petco-style, NOT a vertical grid that
// looks like the sitemap). Each card: image (full-bleed) + title + ONE
// sentence. ---
//
// Per-department card descriptions — ONE sentence explaining what this
// category IS (the explanatory narrative lives ON the card, not as a hero
// wall of text above it). Pulled/condensed from the SEO copy blocks in
// src/lib/shop/seo-copy.ts. The card description tells the shopper "this
// is the cat food department — dry, wet, raw for every life stage" so they
// know what's behind the click without a wall of text on the landing page.
const DEPARTMENT_DESCRIPTION: Record<string, string> = {
  // ---- cat ----
  "cat/beds-bedding": "Bolster, cave, heated, and orthopedic beds for the 16 hours a day a cat sleeps.",
  "cat/bowls-feeders": "Whisker-friendly shallow bowls, elevated stands, and running water fountains.",
  "cat/carriers-containment": "Soft carriers, hard crates, and strollers for vet trips and travel.",
  "cat/cleaners-waste-disposal": "Enzyme cleaners, disposal systems, and potty supplies for clean floors.",
  "cat/clothing-accessories": "Collars, harnesses, bandanas, and seasonal costumes for the well-dressed cat.",
  "cat/food": "Dry kibble, wet pate, raw, and freeze-dried formulas for every life stage.",
  "cat/furniture-scratchers": "Cat trees, scratching posts, window perches, and condos for vertical territory.",
  "cat/grooming-bathing": "Feline-safe shampoos, brushes, nail tools, and waterless grooming wipes.",
  "cat/health-wellness": "Calming aids, dental care, supplements, and flea prevention for indoor cats.",
  "cat/litter-litter-boxes-accessories": "Clumping, crystal, natural, and lightweight litter plus every box style.",
  "cat/steps-ramps": "Steps and ramps so senior or small cats can reach the couch, bed, or window.",
  "cat/toys": "Wands, mice, catnip toys, and electronic chasers for hunters and zoomies.",
  "cat/training-behavior": "Clickers, scratching posts, and deterrents to channel natural behaviors.",
  "cat/treats": "Crunchy, soft, freeze-dried, and lickable treats for training or just because.",
  "cat/flea-tick": "Topical drops, collars, chews, and yard sprays to keep fleas and ticks off cats.",
  // ---- dog ----
  "dog/beds-bedding": "Bolster, orthopedic, cooling, and crate mats sized from teacup to giant breeds.",
  "dog/bowls-feeding": "Stainless, ceramic, slow-feeders, and auto feeders for every dining style.",
  "dog/crates-containment": "Crates, kennels, gates, and pens for safe containment at home and on the road.",
  "dog/cleaning-potty-supplies": "Potty pads, poop bags, diapers, and enzyme cleaners for accidents and pickup.",
  "dog/apparel-accessories": "Coats, sweaters, booties, and bandanas for cold, heat, and dress-up.",
  "dog/collars-harnesses-leashes": "Collars, no-pull harnesses, leashes, and ID tags for every walk.",
  "dog/food": "Dry, wet, raw, freeze-dried, and air-dried food for every breed size and life stage.",
  "dog/grooming-bathing": "Coat-safe shampoos, slicker brushes, nail tools, and deshedding gear.",
  "dog/health-wellness": "Calming aids, dental care, joint supplements, and dewormers for healthy dogs.",
  "dog/outdoor-travel-gear": "Cooling mats, paw balm, travel bowls, and life jackets for Memphis summers.",
  "dog/toys": "Chew, fetch, puzzle, and plush toys built for chewers, fetchers, and pullers.",
  "dog/training-behavior-supplies": "Treat pouches, clickers, and long lines for training that sticks.",
  "dog/treats-chews": "Biscuits, jerky, bully sticks, and dental chews for training and quiet evenings.",
  "dog/flea-tick": "Topicals, collars, chews, and yard sprays to keep fleas and ticks off dogs.",
}

function descriptionFor(deptPath: string): string {
  return DEPARTMENT_DESCRIPTION[deptPath] || ""
}

function PageHeading({ eyebrow, title, description }: { eyebrow: string; title: string; description: string }) {
  return (
    <section className="px-6 pb-5 pt-5 lg:px-12">
      <div className="mx-auto max-w-7xl">
        <p className="text-[13px] font-bold uppercase tracking-[0.14em] text-[#0A0A0A]/70">{eyebrow}</p>
        <h1 className="mt-1.5 font-display text-[32px] font-bold leading-tight text-[#0A0A0A] sm:text-[42px]">{title}</h1>
        <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-neutral-700 lg:text-[16px]">{description}</p>
      </div>
    </section>
  )
}

function TaxonomyHero({
  eyebrow,
  title,
  description,
  image,
  imageAlt,
  quickLinks = [],
}: {
  eyebrow: string
  title: string
  description: string
  image?: string
  imageAlt: string
  quickLinks?: { name: string; href: string; image?: string; imageAlt: string }[]
}) {
  return (
    <section className="px-6 pb-7 pt-5 lg:px-12">
      <div className="mx-auto max-w-7xl">
        <div className="grid overflow-hidden border border-[#0A0A0A]/15 bg-white lg:grid-cols-[1fr_1.05fr]">
          <div className="flex flex-col justify-center px-6 py-7 sm:px-9 lg:py-9">
            <p className="text-[13px] font-bold uppercase tracking-[0.14em] text-[#0A0A0A]/70">{eyebrow}</p>
            <h1 className="mt-2 font-display text-[34px] font-bold leading-tight text-[#0A0A0A] sm:text-[44px]">{title}</h1>
            <p className="mt-3 max-w-lg text-[16px] leading-relaxed text-neutral-700">{description}</p>
            <Link href="#shop-category-carousel" className="mt-5 inline-flex min-h-12 w-fit items-center gap-2 border border-border bg-white px-5 text-[14px] font-bold uppercase tracking-[0.08em] text-brand-teal transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5">
              Browse categories <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
          <div className={`relative flex min-h-[220px] items-center justify-center overflow-hidden sm:min-h-[280px] ${image ? "bg-neutral-100" : "bg-[#0A0A0A]"}`}>
            {image ? (
              <img src={image} alt={imageAlt} className="absolute inset-0 h-full w-full object-cover" />
            ) : (
              <PawPrint className="h-14 w-14 text-white/45" strokeWidth={1.1} aria-hidden="true" />
            )}
          </div>
        </div>
        {quickLinks.length > 0 && (
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {quickLinks.slice(0, 3).map((item) => (
              <Link key={item.href} href={item.href} className="group grid grid-cols-[96px_1fr_auto] items-center gap-3 border border-neutral-200 bg-white p-2 transition-colors hover:border-[#F05A24]">
                {item.image ? (
                  <img src={item.image} alt={item.imageAlt} className="aspect-[4/3] h-full w-full object-cover" />
                ) : (
                  <div className="flex aspect-[4/3] items-center justify-center bg-[#0A0A0A] text-white/45">
                    <PawPrint className="h-6 w-6" strokeWidth={1.2} aria-hidden="true" />
                  </div>
                )}
                <span className="text-[15px] font-semibold leading-snug text-[#0A0A0A] underline-offset-4 decoration-[#F05A24] decoration-2 group-hover:underline">{item.name}</span>
                <Plus className="mr-1 h-4 w-4 text-[#0A0A0A] transition-transform group-hover:rotate-90" aria-hidden="true" />
              </Link>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

// --- Animal Landing Page (/shop/dog, /shop/cat) ---
// H1 + promo banner + horizontal department card carousel. NO sidebar.
// NO narrative. The customer picks a department to drill in.
export async function AnimalLandingPage({
  animal,
  nodeId,
  scopeNodeIds,
  searchParams,
}: {
  animal: ShopNavAnimal
  /** Live animal node id — when present the grid scopes to the live taxonomy. */
  nodeId?: string
  /** Whole-subtree node scope from resolveTaxPath — enterprise grid scope. */
  scopeNodeIds?: string[]
  searchParams?: Record<string, string | string[] | undefined>
}) {
  const path = `/shop/${animal.slug}`
  const seo = findSeoCopy(path)
  const breadcrumb = breadcrumbSchema([
    { name: "Home", url: "/" },
    { name: "Shop", url: "/shop" },
    { name: animal.name, url: path },
  ])

  const itemList = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: animal.name,
    itemListElement: animal.departments.map((d, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: d.name,
      url: `${SITE_URL}${departmentPath(animal.slug, d.slug)}`,
    })),
  }

  const liveDepts = animal.departments.filter((d) => d.productCount == null || d.productCount > 0)
  const photos = await categoryPhotos(liveDepts.map((d) => `${animal.slug}/${d.slug}`))
  const departmentCards = liveDepts.map((d) => ({
    name: d.name,
    description: descriptionFor(`${animal.slug}/${d.slug}`),
    count: d.productCount,
    href: departmentPath(animal.slug, d.slug),
    image: photos.get(`${animal.slug}/${d.slug}`) ?? undefined,
    imageAlt: d.name,
  }))

  return (
    <article className="bg-white">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumb) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(itemList) }} />

      <section className="border-b border-neutral-200 px-6 py-3 lg:px-12">
        <div className="mx-auto max-w-7xl">
          <nav className="flex items-center gap-2 text-[12px] text-ink-soft" aria-label="Breadcrumb">
            <Link href="/" className="hover:text-black">Home</Link>
            <ChevronRight className="h-3 w-3 text-black/40" aria-hidden="true" />
            <Link href="/shop" className="hover:text-black">Shop</Link>
            <ChevronRight className="h-3 w-3 text-black/40" aria-hidden="true" />
            <span className="text-ink">{animal.name}</span>
          </nav>
        </div>
      </section>

      <PageHeading eyebrow="SHOP BY ANIMAL" title={seo?.h1 || animal.name} description={animal.tagline} />
            <ShopHero nodeIds={scopeNodeIds && scopeNodeIds.length > 0 ? scopeNodeIds : nodeId ? [nodeId] : []} heading={`${animal.name} deals`} />

      <CategoryOrbit
        id="orbit-departments"
        title={`${animal.name.replace(" Supplies", "").toUpperCase()} DEPARTMENTS`}
        items={departmentCards.map((c) => ({
          name: c.name,
          href: c.href,
          image: c.image ?? null,
          iconKey: `${animal.slug}/${c.href.split("/").pop()}`,
          count: c.count,
        }))}
      />

      <CategoryCarousel id="shop-category-carousel" title={`Shop ${animal.name.replace(" Supplies", "")} by Department`} cards={departmentCards} />

      {/* The PLP — sidebar (categories + filters) + product grid.
          EVERY shop page has BOTH: the carousel above for browse-by-image,
          AND the sidebar+grid here for actual shopping. The sidebar's
          Categories section shows ONLY this animal's departments (the
          Plp filters by current path). */}
      <section id="shop-grid" className="scroll-mt-16 border-t border-neutral-200 px-6 pb-14 pt-6 lg:px-12">
        <div className="mx-auto max-w-7xl">
          <Plp
            scope={scopeNodeIds && scopeNodeIds.length > 0
              ? { kind: "taxonomy", title: animal.name, path, nodeIds: scopeNodeIds, rootId: nodeId || scopeNodeIds[0] }
              : { kind: "all" }}
            searchParams={searchParams || {}}
            path={path}
          />
        </div>
      </section>

      {/* Grooming cross-sell — single line, no box */}
      <section className="border-t border-neutral-200 bg-neutral-50 px-6 py-8 lg:px-12">
        <div className="mx-auto flex max-w-7xl flex-col items-center gap-3 text-center sm:flex-row sm:justify-between sm:text-left">
          <p className="text-[13px] text-ink-soft">
            <span className="font-bold text-ink">Full-service grooming in Memphis.</span>{" "}
            Bath Only from $45 · Bath &amp; Haircut from $75.
          </p>
          <Link
            href="/book/appointment"
            className="inline-flex items-center gap-2 rounded-md border border-border bg-white px-4 py-2.5 text-[12px] font-bold tracking-[0.12em] text-brand-teal uppercase transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5"
          >
            Book a Groom →
          </Link>
        </div>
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
    </article>
  )
}

// --- Department Page (/shop/dog/food, /shop/cat/beds-bedding) ---
// H1 + promo banner + horizontal subcategory card carousel. NO sidebar.
// The customer picks a subcategory to drill into the leaf where filters appear.
/**
 * Legacy-tree fallback cards for a department's subcategories. The live
 * taxonomy keeps some legacy-shaped groups (e.g. cat/cat-beds) without
 * published children, which would leave the overhead orbit EMPTY — the owner
 * convention is that every page shows its associated category & subcategory
 * circles. This reads the same canonical static tree the sidebar renders,
 * so a page's circles always match its sidebar mapping exactly.
 */
function legacySubCards(
  animalSlug: string,
  deptSlug: string,
  deptName?: string,
  excludeSlug?: string,
): { name: string; count?: number; href: string; image?: string; imageAlt: string }[] {
  const tree = buildNavTreeFromTaxonomy()
  const animalNode = tree.find((a) => a.key === animalSlug)
  const depts = animalNode?.children ?? []
  // Match the live department to the canonical tree by slug first, then by
  // normalized name — the live taxonomy keeps legacy-shaped seeds (cat-beds)
  // alongside the canonical slugs the static tree routes (beds-bedding).
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
  const deptNode =
    depts.find((d) => d.key === `${animalSlug}/${deptSlug}`) ??
    (deptName
      ? depts.find((d) => {
          const live = norm(deptName)
          const own = norm(d.displayName)
          return own === live || own.startsWith(live) || live.startsWith(own)
        })
      : undefined)
  return (deptNode?.children ?? [])
    .filter((s) => !excludeSlug || s.key !== `${animalSlug}/${deptSlug}/${excludeSlug}`)
    .map((s) => ({
      name: s.displayName,
      href: s.path,
      image: categoryImage(s.path),
      imageAlt: s.displayName,
    }))
}

export async function DepartmentPage({
  animal,
  dept,
  scopeNodeIds,
  rootId,
  searchParams,
}: {
  animal: ShopNavAnimal
  dept: ShopNavDepartment
  scopeNodeIds?: string[]
  rootId?: string
  searchParams?: Record<string, string | string[] | undefined>
}) {
  const path = departmentPath(animal.slug, dept.slug)
  const seo = findSeoCopy(path)
  const breadcrumb = breadcrumbSchema([
    { name: "Home", url: "/" },
    { name: "Shop", url: "/shop" },
    { name: animal.name, url: `/shop/${animal.slug}` },
    { name: dept.name, url: path },
  ])

  const itemList = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: dept.name,
    itemListElement: dept.subcategories.map((s, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: s.name,
      url: `${SITE_URL}${subcategoryPath(animal.slug, dept.slug, s.slug)}`,
    })),
  }

  const parentDeptPath = `${animal.slug}/${dept.slug}`
  const liveSubs = dept.subcategories.filter((x) => x.productCount == null || x.productCount > 0)
  const photos = await categoryPhotos(liveSubs.map((x) => `${parentDeptPath}/${x.slug}`))
  // Owner convention: EVERY page shows its associated category & subcategory
  // circles overhead. When the live taxonomy group has no published
  // subcategories (e.g. cat/cat-beds — a legacy-shaped seed), fall back to
  // the canonical static tree the sidebar renders, so the circles always
  // match the sidebar mapping exactly.
  const legacySubs = legacySubCards(animal.slug, dept.slug, dept.name)
  const subcategoryCards = (liveSubs.length > 0 ? liveSubs.map((x) => ({
    name: x.name,
    count: x.productCount,
    href: subcategoryPath(animal.slug, dept.slug, x.slug),
    image: photos.get(`${parentDeptPath}/${x.slug}`) ?? undefined,
    imageAlt: x.name,
  })) : legacySubs)

  return (
    <article className="bg-white">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumb) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(itemList) }} />

      <section className="border-b border-neutral-200 px-6 py-3 lg:px-12">
        <div className="mx-auto max-w-7xl">
          <nav className="flex flex-wrap items-center gap-2 text-[12px] text-ink-soft" aria-label="Breadcrumb">
            <Link href="/" className="hover:text-black">Home</Link>
            <ChevronRight className="h-3 w-3 text-black/40" aria-hidden="true" />
            <Link href="/shop" className="hover:text-black">Shop</Link>
            <ChevronRight className="h-3 w-3 text-black/40" aria-hidden="true" />
            <Link href={`/shop/${animal.slug}`} className="hover:text-black">{animal.name}</Link>
            <ChevronRight className="h-3 w-3 text-black/40" aria-hidden="true" />
            <span className="text-ink">{dept.name}</span>
          </nav>
        </div>
      </section>

      <PageHeading eyebrow={animal.name} title={seo?.h1 || dept.name} description={descriptionFor(`${animal.slug}/${dept.slug}`)} />
            <ShopHero nodeIds={scopeNodeIds ?? []} heading={`${dept.name} deals`} />

      {subcategoryCards.length > 0 && (
        <CategoryOrbit
          id="orbit-subcategories"
          title="SUBCATEGORIES"
          items={subcategoryCards.map((c) => ({
            name: c.name,
            href: c.href,
            image: c.image ?? null,
            iconKey: c.href.replace("/shop/", ""),
            count: c.count,
          }))}
        />
      )}

      {subcategoryCards.length > 0 && (
        <CategoryCarousel id="shop-category-carousel" title="Shop by Category" cards={subcategoryCards} />
      )}

      {/* The PLP — sidebar (categories + filters) + product grid.
          EVERY shop page has BOTH: the carousel above for browse-by-image,
          AND the sidebar+grid here for actual shopping. */}
      <section id="shop-grid" className="scroll-mt-16 border-t border-neutral-200 px-6 pb-14 pt-6 lg:px-12">
        <div className="mx-auto max-w-7xl">
          <Plp
            scope={scopeNodeIds && scopeNodeIds.length > 0
              ? { kind: "taxonomy", title: dept.name, path, nodeIds: scopeNodeIds, rootId: rootId || scopeNodeIds[0] }
              : { kind: "all" }}
            searchParams={searchParams || {}}
            path={path}
          />
        </div>
      </section>

      {/* Grooming cross-sell — single line, no box */}
      <section className="border-t border-neutral-200 bg-neutral-50 px-6 py-8 lg:px-12">
        <div className="mx-auto flex max-w-7xl flex-col items-center gap-3 text-center sm:flex-row sm:justify-between sm:text-left">
          <p className="text-[13px] text-ink-soft">
            <span className="font-bold text-ink">Or let our Memphis groomers handle it.</span>{" "}
            Bath Only from $45 · Bath &amp; Haircut from $75.
          </p>
          <Link
            href="/book/appointment"
            className="inline-flex items-center gap-2 rounded-md border border-border bg-white px-4 py-2.5 text-[12px] font-bold tracking-[0.12em] text-brand-teal uppercase transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5"
          >
            Book a Groom →
          </Link>
        </div>
      </section>

      {/* SEO block — hidden for crawlers */}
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
    </article>
  )
}

// --- Subcategory Page (/shop/dog/food/dry-food, /shop/cat/beds-bedding/bolster-cat-beds) ---
// THIS is the leaf — the customer is browsing actual products. H1 + 1-line
// intro + Plp (sidebar filters + product grid + sort toolbar).
export async function SubcategoryPage({
  animal,
  dept,
  subSlug,
  subName,
  scopeNodeIds,
  rootId,
  searchParams,
}: {
  animal: ShopNavAnimal
  dept: ShopNavDepartment
  subSlug: string
  subName: string
  scopeNodeIds?: string[]
  rootId?: string
  searchParams?: Record<string, string | string[] | undefined>
}) {
  const path = subcategoryPath(animal.slug, dept.slug, subSlug)
  const seo = findSeoCopy(path)
  const breadcrumb = breadcrumbSchema([
    { name: "Home", url: "/" },
    { name: "Shop", url: "/shop" },
    { name: animal.name, url: `/shop/${animal.slug}` },
    { name: dept.name, url: departmentPath(animal.slug, dept.slug) },
    { name: subName, url: path },
  ])
  const deptPath = `${animal.slug}/${dept.slug}`
  const liveSiblings = dept.subcategories.filter((x) => x.slug !== subSlug && (x.productCount == null || x.productCount > 0))
  const photos = await categoryPhotos(liveSiblings.map((x) => `${deptPath}/${x.slug}`))
  // Same owner convention as the department orbit: when the live group has no
  // published siblings, the canonical static tree supplies the circles.
  const siblingCards = liveSiblings.length > 0 ? liveSiblings.map((x) => ({
    name: x.name,
    count: x.productCount,
    href: subcategoryPath(animal.slug, dept.slug, x.slug),
    image: photos.get(`${deptPath}/${x.slug}`) ?? undefined,
    imageAlt: x.name,
  })) : legacySubCards(animal.slug, dept.slug, dept.name, subSlug)

  return (
    <article className="bg-white">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumb) }} />

      <section className="border-b border-neutral-200 px-6 py-3 lg:px-12">
        <div className="mx-auto max-w-7xl">
          <nav className="flex flex-wrap items-center gap-2 text-[12px] text-ink-soft" aria-label="Breadcrumb">
            <Link href="/" className="hover:text-black">Home</Link>
            <ChevronRight className="h-3 w-3 text-black/40" aria-hidden="true" />
            <Link href="/shop" className="hover:text-black">Shop</Link>
            <ChevronRight className="h-3 w-3 text-black/40" aria-hidden="true" />
            <Link href={`/shop/${animal.slug}`} className="hover:text-black">{animal.name}</Link>
            <ChevronRight className="h-3 w-3 text-black/40" aria-hidden="true" />
            <Link href={departmentPath(animal.slug, dept.slug)} className="hover:text-black">{dept.name}</Link>
            <ChevronRight className="h-3 w-3 text-black/40" aria-hidden="true" />
            <span className="text-ink">{subName}</span>
          </nav>
        </div>
      </section>

      <PageHeading eyebrow={dept.name} title={seo?.h1 || subName} description={`Shop ${subName.toLowerCase()} at All About Pawz Memphis, selected for quality and everyday use.`} />
            <ShopHero nodeIds={scopeNodeIds ?? []} heading={`${subName} deals`} />

      {siblingCards.length > 0 && (
        <CategoryOrbit
          id="orbit-siblings"
          title={`MORE IN ${dept.name.toUpperCase()}`}
          items={siblingCards.map((c) => ({
            name: c.name,
            href: c.href,
            image: c.image ?? null,
            iconKey: c.href.replace("/shop/", ""),
            count: c.count,
          }))}
        />
      )}

      {siblingCards.length > 0 && (
        <CategoryCarousel id="shop-category-carousel" title={`More in ${dept.name}`} cards={siblingCards} />
      )}

      <section className="px-6 pb-14 pt-6 lg:px-12">
        <div className="mx-auto max-w-7xl">
          <Plp
            scope={scopeNodeIds && scopeNodeIds.length > 0
              ? { kind: "taxonomy", title: subName, path, nodeIds: scopeNodeIds, rootId: rootId || scopeNodeIds[0] }
              : { kind: "all" }}
            searchParams={searchParams || {}}
            path={path}
          />
        </div>
      </section>

      {/* Grooming cross-sell — single line, no box */}
      <section className="border-t border-neutral-200 bg-neutral-50 px-6 py-8 lg:px-12">
        <div className="mx-auto flex max-w-7xl flex-col items-center gap-3 text-center sm:flex-row sm:justify-between sm:text-left">
          <p className="text-[13px] text-ink-soft">
            <span className="font-bold text-ink">Shop supplies, then book the groom.</span>{" "}
            Bath Only from $45 · Bath &amp; Haircut from $75.
          </p>
          <Link
            href="/book/appointment"
            className="inline-flex items-center gap-2 rounded-md border border-border bg-white px-4 py-2.5 text-[12px] font-bold tracking-[0.12em] text-brand-teal uppercase transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5"
          >
            Book a Groom →
          </Link>
        </div>
      </section>

      {/* SEO block — hidden for crawlers */}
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
    </article>
  )
}

// Helper — resolve a taxonomy path to the right template
export function resolveTaxonomyPage(segments: string[]): {
  type: "animal" | "department" | "subcategory"
  animal?: ShopNavAnimal
  dept?: ShopNavDepartment
  subSlug?: string
} | null {
  if (segments.length === 0) return null

  const animalSlug = segments[0]
  const animal = SHOP_NAV_TAXONOMY.find(a => a.slug === animalSlug)
  if (!animal) return null

  if (segments.length === 1) {
    return { type: "animal", animal }
  }

  const deptSlug = segments[1]
  const dept = animal.departments.find(d => d.slug === deptSlug)
  if (!dept) return null

  if (segments.length === 2) {
    return { type: "department", animal, dept }
  }

  // Subcategory or deeper
  return { type: "subcategory", animal, dept, subSlug: segments[2] }
}
