import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { ChevronRight, PawPrint } from "lucide-react"
import { SITE_URL } from "@/lib/site-url"
import { findSeoCopy } from "@/lib/shop/seo-copy"
import { BUSINESS } from "@/lib/business"
import { SHOP_ANIMALS, SHOP_NAV_TAXONOMY } from "@/lib/shop-nav"
import { ShopHero } from "@/components/site/shop/shop-hero"
import { CategoryOrbit, type OrbitItem } from "@/components/site/shop/category-orbit"
import { TopSellers } from "@/components/site/shop/top-sellers"
import { categoryPhotos } from "@/lib/shop/category-media"
import { SearchResults } from "@/components/site/shop/search-results"
import { CheckoutIsland } from "@/components/site/shop/checkout-island"
import { getTaxonomyTree, resolveTaxPath } from "@/lib/shop/taxonomy-db"
import { canonicalGroups } from "@/lib/shop/nav-groups"
import { animalImage, categoryImage } from "@/lib/shop/category-images"
import { resolveSiteTenant } from "@/lib/site-tenant"
import { getSiteTemplate } from "@/lib/site-templates"

const baseMetadata: Metadata = {
  title: "Dog & Cat Supplies, grooming & shopping in Memphis, TN | All About Pawz",
  description:
    "Shop dog and cat supplies, book grooming, and find Memphis deals at All About Pawz — Memphis' full-service grooming and shopping destination.",
  alternates: { canonical: `${SITE_URL}/shop` },
}

export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  const sp = await searchParams
  const q = Array.isArray(sp.q) ? sp.q[0] : sp.q
  if (q) {
    return {
      title: `Search: ${q} | All About Pawz`,
      robots: { index: false, follow: true },
      alternates: { canonical: `${SITE_URL}/shop` },
    }
  }
  return baseMetadata
}

// ---------------------------------------------------------------------------
// /shop — the shop landing. Petco-style: H1 + promo banner + horizontal
// animal cards (Cat, Dog). NO sidebar (it appears on the leaf subcategory
// pages). NO narrative. The customer picks an animal to drill in.
// ---------------------------------------------------------------------------

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function ShopPage({ searchParams }: PageProps) {
  const sp = await searchParams
  const q = (Array.isArray(sp.q) ? sp.q[0] : sp.q)?.trim()
  if (q) return <SearchResults searchParams={sp} />
  const seo = findSeoCopy("/shop")

  const tree = await getTaxonomyTree().catch(() => [] as Awaited<ReturnType<typeof getTaxonomyTree>>)
  const liveBySlug = new Map(tree.map((a) => [a.slug === "small-animal" ? "small-pet" : a.slug, a] as const))

  const animalCards = SHOP_ANIMALS.map((animal) => {
    const taxonomy = SHOP_NAV_TAXONOMY.find((entry) => entry.slug === animal.slug)
    return {
      ...animal,
      description: taxonomy?.tagline || "Browse the full collection.",
      departments: taxonomy?.departments || [],
      count: liveBySlug.get(animal.slug)?.productCount ?? 0,
      image: animalImage(animal.slug),
    }
  })

  const mosaicRows = await Promise.all(
    ["dog", "cat"].map(async (slug) => {
      const a = liveBySlug.get(slug)
      if (!a) return null
      const groups = canonicalGroups(a.groups).filter((g) => g.productCount > 0).slice(0, 8)
      const photos = await categoryPhotos(groups.map((g) => `${slug}/${g.slug}`))
      return {
        slug,
        name: slug === "dog" ? "Dog" : "Cat",
        depts: groups.map((g) => ({
          name: g.name,
          href: `/shop/${slug}/${g.slug}`,
          count: g.productCount,
          image: photos.get(`${slug}/${g.slug}`) ?? null,
        })),
      }
    }),
  ).then((r) => r.filter((x): x is NonNullable<typeof x> => !!x))

  const topNodeIds = (await Promise.all(["dog", "cat"].map((s) => resolveTaxPath([s]).then((r) => r?.nodeIds ?? []).catch(() => [])))).flat()

  // Overhead circle strip — every animal + live department as a round chip.
  const orbitItems: OrbitItem[] = [
    ...tree.map((a) => ({
      name: a.name,
      href: `/shop/${a.slug}`,
      image: animalImage(a.slug),
      iconKey: a.slug,
    })),
    ...tree.flatMap((a) =>
      a.groups.map((g) => ({
        name: g.name,
        href: `/shop/${a.slug}/${g.slug}`,
        image: g.heroImageUrl ?? categoryImage(`/${a.slug}/${g.slug}`) ?? null,
        iconKey: `${a.slug}/${g.slug}`,
      })),
    ),
  ]

  // S6 template switch: "house" is the landing below, unchanged.
  // "salon" rearranges the SAME computed data (animal cards, orbit
  // items, top sellers, mosaic rows, promo hero) into a centered,
  // brand-tinted composition. Empty-data behavior is inherited from
  // the islands themselves: CategoryOrbit and TopSellers render
  // nothing when their lists are empty, ShopHero always carries its
  // two built-in house slides, and the animal cards come from the
  // SHOP_ANIMALS code constant (photo or PawPrint fallback, live
  // count or 0) — so an empty taxonomy/catalog still leaves a
  // complete landing: header, shop-by-pet, promo hero, perks, and
  // the grooming cross-sell.
  const tenant = await resolveSiteTenant()
  const template = getSiteTemplate(tenant.templateKey)

  if (template.key === "salon") {
    const primary = tenant.primaryColor || "#F2C500"
    return (
      <article className="bg-white">
        <Suspense fallback={null}>
          <div className="mx-auto max-w-7xl px-4 py-6 lg:px-12">
            <CheckoutIsland />
          </div>
        </Suspense>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "BreadcrumbList",
              itemListElement: [
                { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` },
                { "@type": "ListItem", position: 2, name: "Shop", item: `${SITE_URL}/shop` },
              ],
            }),
          }}
        />

        {/* SALON HEADER — centered, brand rule on top (house left-aligns). */}
        <section className="border-b border-neutral-200 px-6 py-8 text-center lg:px-12 lg:py-10" style={{ borderTop: `4px solid ${primary}` }}>
          <div className="mx-auto max-w-7xl">
            <nav className="flex items-center justify-center gap-2 text-[12px] text-ink-soft" aria-label="Breadcrumb">
              <Link href="/" className="hover:text-black">Home</Link>
              <ChevronRight className="h-3 w-3 text-black/40" aria-hidden="true" />
              <span className="text-ink">Shop</span>
            </nav>
            <p className="eyebrow mt-4" style={{ color: primary }}>{tenant.name.toUpperCase()}</p>
            <h1 className="mt-2 font-display text-[28px] leading-[1.15] text-ink lg:text-[36px]">
              {seo?.h1 || "Shop Dog & Cat Supplies in Memphis, TN"}
            </h1>
            <p className="mx-auto mt-2 max-w-2xl text-[13px] leading-relaxed text-ink-soft">
              Locally owned pet supply shop and grooming salon at {BUSINESS.address.street}.
              Pick an animal to start.
            </p>
          </div>
        </section>

        {/* SHOP BY PET FIRST — house runs it below the top sellers. */}
        <section className="px-4 py-8 lg:px-12">
          <div className="mx-auto max-w-7xl">
            <h2 className="text-center font-display text-[22px] font-bold text-[#0A0A0A] lg:text-[26px]">Shop by pet</h2>
            <div className="mt-5 flex flex-wrap justify-center gap-x-8 gap-y-6">
              {animalCards.map((c) => (
                <Link key={c.href} href={c.href} className="group flex w-[112px] flex-col items-center text-center">
                  <span className="flex h-[104px] w-[104px] items-center justify-center overflow-hidden rounded-full border-2 border-neutral-200 bg-[#F4F6FA] transition-colors group-hover:border-[#F2C500]">
                    {c.image ? (
                      <img src={c.image} alt="" loading="lazy" className="h-full w-full object-cover" />
                    ) : (
                      <PawPrint className="h-9 w-9 text-[#0A0A0A]/40" aria-hidden="true" />
                    )}
                  </span>
                  <span className="mt-2 text-[13.5px] font-semibold text-[#0A0A0A] group-hover:underline">{c.name}</span>
                </Link>
              ))}
            </div>
          </div>
        </section>

        <CategoryOrbit id="shop-category-orbit" title="SHOP BY CATEGORY" items={orbitItems} />

        <TopSellers nodeIds={topNodeIds} title="Top sellers" />

        {/* PROMO HERO LAST among the merchandising surfaces in salon —
            house leads with it. */}
        <ShopHero heading="All About Pawz shop offers" />

        {mosaicRows.map((row) => (
          <section key={row.slug} className="border-t border-neutral-200 px-4 py-8 lg:px-12">
            <div className="mx-auto max-w-7xl">
              <div className="flex items-end justify-between">
                <h2 className="font-display text-[22px] font-bold text-[#0A0A0A] lg:text-[26px]">Popular {row.name} categories</h2>
                <Link href={`/shop/${row.slug}`} className="text-[13px] font-bold text-[#0A0A0A] underline decoration-[#F2C500] decoration-2 underline-offset-4">All {row.name} supplies</Link>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
                {row.depts.map((d) => (
                  <Link key={d.href} href={d.href} className="group block overflow-hidden border border-neutral-200 bg-white transition-colors hover:border-[#F2C500]">
                    <div className="relative aspect-[4/3] bg-white">
                      {d.image ? (
                        <img src={d.image} alt={d.name} loading="lazy" className="h-full w-full object-contain p-3 transition-transform duration-300 group-hover:scale-105" />
                      ) : (
                        <div className="flex h-full items-center justify-center bg-[#F4F6FA]"><PawPrint className="h-10 w-10 text-[#0A0A0A]/35" aria-hidden="true" /></div>
                      )}
                    </div>
                    <div className="border-t border-neutral-100 px-3 py-2.5">
                      <p className="text-[14px] font-semibold leading-snug text-[#0A0A0A]">{d.name}</p>
                      <p className="text-[11.5px] text-neutral-500">{d.count.toLocaleString()} products</p>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        ))}

        <section className="px-4 pb-2 pt-6 lg:px-12" aria-label="Member perks">
          <div className="mx-auto grid max-w-7xl grid-cols-2 gap-3 md:grid-cols-4">
            {[
              { t: "Free Shipping Club", d: "Free shipping on reship essentials", h: "/free-shipping" },
              { t: "Reship & save", d: "Food and treats, on your schedule", h: "/free-shipping" },
              { t: "Book a groom", d: "Bath from $45 · Haircut from $75", h: "/book/appointment" },
              { t: "Talk to a vet", d: "Tele-vet follow-up from home", h: "/book/vet" },
            ].map((x) => (
              <Link key={x.t} href={x.h} className="border border-neutral-200 bg-white px-4 py-3 transition-colors hover:border-[#F2C500]">
                <p className="text-[14px] font-bold text-[#0A0A0A]">{x.t}</p>
                <p className="mt-0.5 text-[12px] text-neutral-600">{x.d}</p>
              </Link>
            ))}
          </div>
        </section>

        <section className="mt-6 border-t border-neutral-200 bg-neutral-50 px-6 py-8 lg:px-12">
          <div className="mx-auto flex max-w-7xl flex-col items-center gap-3 text-center sm:flex-row sm:justify-between sm:text-left">
            <p className="text-[13px] text-ink-soft">
              <span className="font-bold text-ink">Shop supplies, then book the groom.</span>{" "}
              Bath Only from $45 · Bath &amp; Haircut from $75.
            </p>
            <Link
              href="/book/appointment"
              className="inline-flex items-center gap-2 rounded-md bg-[#0A0A0A] px-4 py-2.5 text-[12px] font-bold tracking-[0.12em] text-white uppercase transition-colors hover:bg-[#0A0A0A]"
            >
              Book a Groom →
            </Link>
          </div>
        </section>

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

  return (
    <article className="bg-white">
      {/* Checkout wizard takes over when ?checkout=1 or ?checkout=success.
          Renders null otherwise. */}
      <Suspense fallback={null}>
        <div className="mx-auto max-w-7xl px-4 py-6 lg:px-12">
          <CheckoutIsland />
        </div>
      </Suspense>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` },
              { "@type": "ListItem", position: 2, name: "Shop", item: `${SITE_URL}/shop` },
            ],
          }),
        }}
      />

      {/* Breadcrumb + H1 + 1-sentence intro. NO narrative wall. */}
      <section className="border-b border-neutral-200 px-6 py-6 lg:px-12 lg:py-8">
        <div className="mx-auto max-w-7xl">
          <nav className="flex items-center gap-2 text-[12px] text-ink-soft" aria-label="Breadcrumb">
            <Link href="/" className="hover:text-black">Home</Link>
            <ChevronRight className="h-3 w-3 text-black/40" aria-hidden="true" />
            <span className="text-ink">Shop</span>
          </nav>
          <h1 className="mt-3 font-display text-[28px] leading-[1.15] text-ink lg:text-[36px]">
            {seo?.h1 || "Shop Dog & Cat Supplies in Memphis, TN"}
          </h1>
          <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-ink-soft">
            Locally owned pet supply shop and grooming salon at {BUSINESS.address.street}.
            Pick an animal to start.
          </p>
        </div>
      </section>

      <ShopHero heading="All About Pawz shop offers" />

      <CategoryOrbit id="shop-category-orbit" title="SHOP BY CATEGORY" items={orbitItems} />

      <section className="px-4 pb-2 lg:px-12" aria-label="Member perks">
        <div className="mx-auto grid max-w-7xl grid-cols-2 gap-3 md:grid-cols-4">
          {[
            { t: "Free Shipping Club", d: "Free shipping on reship essentials", h: "/free-shipping" },
            { t: "Reship & save", d: "Food and treats, on your schedule", h: "/free-shipping" },
            { t: "Book a groom", d: "Bath from $45 · Haircut from $75", h: "/book/appointment" },
            { t: "Talk to a vet", d: "Tele-vet follow-up from home", h: "/book/vet" },
          ].map((x) => (
            <Link key={x.t} href={x.h} className="border border-neutral-200 bg-white px-4 py-3 transition-colors hover:border-[#F2C500]">
              <p className="text-[14px] font-bold text-[#0A0A0A]">{x.t}</p>
              <p className="mt-0.5 text-[12px] text-neutral-600">{x.d}</p>
            </Link>
          ))}
        </div>
      </section>

      <TopSellers nodeIds={topNodeIds} title="Top sellers" />

      <section className="px-4 py-8 lg:px-12">
        <div className="mx-auto max-w-7xl">
          <h2 className="font-display text-[22px] font-bold text-[#0A0A0A] lg:text-[26px]">Shop by pet</h2>
          <div className="mt-5 flex flex-wrap justify-center gap-x-8 gap-y-6 sm:justify-start">
            {animalCards.map((c) => (
              <Link key={c.href} href={c.href} className="group flex w-[112px] flex-col items-center text-center">
                <span className="flex h-[104px] w-[104px] items-center justify-center overflow-hidden rounded-full border-2 border-neutral-200 bg-[#F4F6FA] transition-colors group-hover:border-[#F2C500]">
                  {c.image ? (
                    <img src={c.image} alt="" loading="lazy" className="h-full w-full object-cover" />
                  ) : (
                    <PawPrint className="h-9 w-9 text-[#0A0A0A]/40" aria-hidden="true" />
                  )}
                </span>
                <span className="mt-2 text-[13.5px] font-semibold text-[#0A0A0A] group-hover:underline">{c.name}</span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {mosaicRows.map((row) => (
        <section key={row.slug} className="border-t border-neutral-200 px-4 py-8 lg:px-12">
          <div className="mx-auto max-w-7xl">
            <div className="flex items-end justify-between">
              <h2 className="font-display text-[22px] font-bold text-[#0A0A0A] lg:text-[26px]">Popular {row.name} categories</h2>
              <Link href={`/shop/${row.slug}`} className="text-[13px] font-bold text-[#0A0A0A] underline decoration-[#F2C500] decoration-2 underline-offset-4">All {row.name} supplies</Link>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
              {row.depts.map((d) => (
                <Link key={d.href} href={d.href} className="group block overflow-hidden border border-neutral-200 bg-white transition-colors hover:border-[#F2C500]">
                  <div className="relative aspect-[4/3] bg-white">
                    {d.image ? (
                      <img src={d.image} alt={d.name} loading="lazy" className="h-full w-full object-contain p-3 transition-transform duration-300 group-hover:scale-105" />
                    ) : (
                      <div className="flex h-full items-center justify-center bg-[#F4F6FA]"><PawPrint className="h-10 w-10 text-[#0A0A0A]/35" aria-hidden="true" /></div>
                    )}
                  </div>
                  <div className="border-t border-neutral-100 px-3 py-2.5">
                    <p className="text-[14px] font-semibold leading-snug text-[#0A0A0A]">{d.name}</p>
                    <p className="text-[11.5px] text-neutral-500">{d.count.toLocaleString()} products</p>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>
      ))}

      {/* Grooming cross-sell — single line, no box */}
      <section className="border-t border-neutral-200 bg-neutral-50 px-6 py-8 lg:px-12">
        <div className="mx-auto flex max-w-7xl flex-col items-center gap-3 text-center sm:flex-row sm:justify-between sm:text-left">
          <p className="text-[13px] text-ink-soft">
            <span className="font-bold text-ink">Shop supplies, then book the groom.</span>{" "}
            Bath Only from $45 · Bath &amp; Haircut from $75.
          </p>
          <Link
            href="/book/appointment"
            className="inline-flex items-center gap-2 rounded-md bg-[#0A0A0A] px-4 py-2.5 text-[12px] font-bold tracking-[0.12em] text-white uppercase transition-colors hover:bg-[#0A0A0A]"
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
