import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { SITE_URL } from "@/lib/site-url"
import { CheckoutIsland } from "@/components/site/shop/checkout-island"
import { Marketplace } from "@/components/site/market/Marketplace"
import { Plp } from "@/components/site/shop/plp"
import { MarketCategoryShell } from "@/components/site/market/MarketCategoryShell"
import { MarketCategoryHeader } from "@/components/site/market/category-header"
import { MarketEditorial } from "@/components/site/market/MarketEditorial"
import { searchEnterpriseProducts } from "@/lib/enterprise/catalog"
import { breadcrumbSchema } from "@/lib/business"
import { getAllProductsPage, getUnifiedMarketTree } from "@/lib/shop/market-data"

const baseMetadata: Metadata = {
  title: "Shop the Marketplace — Pet Products for Every Animal | All About Pawz",
  description:
    "Browse the All About Pawz global marketplace: real products for dogs, cats, birds, reptiles, small pets and fish — live pricing, seller details, and guest checkout.",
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
// /shop — the GLOBAL MARKETPLACE landing (Task 2, 2026-10-20).
//
// Moved from (site) to (marketing): the marketplace carries its OWN full
// chrome (utility bar → market header → … → streamlined footer) in the
// aapawz-landing design language, exactly like the home page, so it renders
// WITHOUT SiteChrome. The live catalog search (?q=…) and the real checkout
// wizard entry (?checkout=1) keep working: the SearchResults branch and the
// CheckoutIsland Suspense mount are preserved from the previous page.
//
// /shop is the ALL PRODUCTS page (owner spec, 2026-10-22): page 1 of the
// whole sellable catalog server-renders here (getAllProductsPage — every
// animal department's subtree, real sellers via loadSoldByForItems), the
// taxonomy sidebar comes from the LIVE Supabase catalog, and the grid's
// Load More button appends further pages from /api/shop/products.
// Fail-soft: a DB hiccup renders the honest empty state, never fake products.
// ---------------------------------------------------------------------------

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function ShopPage({ searchParams }: PageProps) {
  const sp = await searchParams
  const q = (Array.isArray(sp.q) ? sp.q[0] : sp.q)?.trim()
  if (q) {
    // SEARCH UNIFIED WITH THE REDESIGN (owner ticket 2026-10-28): both the
    // header search and the on-page marketplace bar submit to /shop?q=… —
    // this branch renders the SAME surface every category/subcategory page
    // renders: market chrome + category header + the market-skin Plp
    // (unified sidebar disposition, MarketProductCard grid, toolbar, brand
    // facets, filter drawer, pagination, working hover quick-add modal).
    // The legacy Price/Brand SearchResults page (search-results.tsx) is
    // retired from this route — its file stays on disk for rollback.
    //
    // OWNER REVISIONS 2026-10-29:
    //   • Header reads "N+ results for “dog”" — the search's own hit count;
    //     the FTS hit list caps at 240, so a capped search renders "240+"
    //     (the exact pattern the owner specced).
    //   • Breadcrumb trail is Home / Shop / “dog” — the duplicated "Shop"
    //     crumb (the old trail re-listed Shop) is gone; every crumb is a
    //     link (owner: crumbs exist to navigate back).
    //   • The editorial journey closes the search page too — Sponsored
    //     Listings + the three bands (owner: "the search pages are missing
    //     the editorial sections").
    const [countRes] = await Promise.all([
      searchEnterpriseProducts({ q, page: 1, perPage: 1 }).catch(() => ({
        items: [],
        total: 0,
        page: 1,
        pages: 1,
        brands: [],
      })),
    ])
    const total = countRes.total
    const countLabel = total >= 240 ? "240+" : total.toLocaleString("en-US")
    return (
      <MarketCategoryShell>
        <MarketCategoryHeader
          eyebrow="ALL ABOUT PAWZ / SHOP / SEARCH"
          title={total > 0 ? `${countLabel} results for “${q}”` : `No results for “${q}”`}
          trail={[{ name: `“${q}”`, path: `/shop?q=${encodeURIComponent(q)}` }]}
          blurb={`Results for “${q}” across the whole marketplace — the same catalog, cards, and quick-add as every category aisle.`}
        />
        <section className="content section market-section">
          <div className="container">
            <Plp
              skin="market"
              scope={{ kind: "search", q }}
              searchParams={sp}
              path="/shop"
              marketAnimal={null}
              scopeLabel={`Search: “${q}”`}
            />
          </div>
        </section>
        <MarketEditorial />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(
              breadcrumbSchema([
                { name: "Home", url: "/" },
                { name: "Shop", url: "/shop" },
                { name: `Search: ${q}`, url: `/shop?q=${encodeURIComponent(q)}` },
              ]),
            ),
          }}
        />
      </MarketCategoryShell>
    )
  }

  const [firstPage, unifiedTree] = await Promise.all([
    getAllProductsPage({ page: 1 }).catch(() => ({ items: [], total: 0, page: 1, pages: 0 })),
    getUnifiedMarketTree(),
  ])

  return (
    <article className="bg-white">
      {/* Checkout wizard takes over when ?checkout=1 or ?checkout=success.
          Renders null otherwise — no wrapper padding so the utility bar
          sits flush at the top (the wizard carries its own spacing). */}
      <Suspense fallback={null}>
        <div className="mx-auto max-w-7xl px-4 lg:px-12">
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

      {/* Ad Center page-top slot REMOVED (owner order 2026-10-21 evening):
          the served house creative rendered ahead of the Marketplace's
          sticky header, got clipped under it, and pushed the Delivering-to
          strip down the page. Ads return later on the RIGHT rail and
          between cards — never above the content. */}

      <Marketplace initialItems={firstPage.items} initialTotal={firstPage.total} unifiedTree={unifiedTree} />

      {/* SEO block — hidden for crawlers. The marketplace page renders its
          own honest copy (the salon-era SEO corpus entry for /shop — grooming
          salon, Bath Club, Waring Rd — is NOT shipped on the shop page). The
          department links below are the REAL live taxonomy routes. */}
      <details className="hidden">
        <summary>SEO copy + marketplace departments</summary>
        <p>
          The All About Pawz marketplace brings together products for every kind of animal — dogs,
          cats, birds, reptiles, small pets, and fish — from the live catalog. Browse by animal,
          drill into departments, compare options side by side, and check out as a guest.
        </p>
        <p>
          Every listing carries real pricing, seller attribution, and product information from the
          catalog. Guest checkout is designed in: no account required to place an order, and
          delivery terms are shown before payment.
        </p>
        <ul>
          {unifiedTree.slice(0, 7).map((n) => (
            <li key={n.key}>
              <Link href={n.href}>{n.label}</Link>
            </li>
          ))}
        </ul>
      </details>
    </article>
  )
}
