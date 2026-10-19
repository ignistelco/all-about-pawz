import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { SITE_URL } from "@/lib/site-url"
import { findSeoCopy } from "@/lib/shop/seo-copy"
import { SearchResults } from "@/components/site/shop/search-results"
import { CheckoutIsland } from "@/components/site/shop/checkout-island"
import { Marketplace } from "@/components/site/market/Marketplace"
import { getMarketPool, getMarketTaxonomy } from "@/lib/shop/market-data"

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
// /shop — the GLOBAL MARKETPLACE landing (Task 2, 2026-10-20).
//
// Moved from (site) to (marketing): the marketplace carries its OWN full
// chrome (utility bar → market header → … → streamlined footer) in the
// aapawz-landing design language, exactly like the home page, so it renders
// WITHOUT SiteChrome. The live catalog search (?q=…) and the real checkout
// wizard entry (?checkout=1) keep working: the SearchResults branch and the
// CheckoutIsland Suspense mount are preserved from the previous page.
//
// The product pool + taxonomy sidebar come from the LIVE Supabase catalog
// (getMarketPool / getMarketTaxonomy — best-sellers per animal department
// plus group-tagged picks, real sellers via loadSoldByForItems). Fail-soft:
// a DB hiccup renders the honest empty state, never fake products.
// ---------------------------------------------------------------------------

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function ShopPage({ searchParams }: PageProps) {
  const sp = await searchParams
  const q = (Array.isArray(sp.q) ? sp.q[0] : sp.q)?.trim()
  if (q) return <SearchResults searchParams={sp} />
  const seo = findSeoCopy("/shop")

  const [pool, taxonomy] = await Promise.all([getMarketPool(), getMarketTaxonomy()])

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

      <Marketplace pool={pool} taxonomy={taxonomy} />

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
