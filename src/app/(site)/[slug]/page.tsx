import type { Metadata } from "next"
import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { SearchHome, queryFromSegments } from "@/components/site/shop/search-home"
import { PageHeader } from "@/components/site/site-chrome"
import { footerDestination } from "@/lib/footer-destinations"
import { SITE_URL } from "@/lib/site-url"

type PageProps = { params: Promise<{ slug: string }> }

// No build-time prerendering: pages render on first visit and cache via
// ISR, the same pattern as products/[slug].
//
// This page is deliberately HOST-INDEPENDENT: everything it renders is
// a function of the slug alone (footer destinations, else the search
// home), so ISR generation never touches a request-scoped API. Tenant
// template pages — the one slug family whose content depends on the
// host — are NOT resolved here: tenant resolution reads headers(),
// which kills ISR generation outright (the 2026-10-23 root-500: every
// fresh unknown slug 500'd while cached pages served). The proxy
// resolves tenant template slugs for tenant hosts and rewrites exactly
// those to the dynamic twin at (site)/tenant-site/[slug]; everything
// else lands here and generates statically.
export const dynamicParams = true
export const revalidate = 3600

export async function generateStaticParams() {
  return []
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const destination = footerDestination(slug)
  if (!destination) {
    // Unmatched slug → the search home (owner doctrine 2026-10-22: no
    // 404 pages, no error pages; the path's words become the search
    // query). Metadata mirrors /shop?q= — named for the terms, kept
    // out of the index.
    const terms = queryFromSegments([slug])
    return {
      title: `Search: ${terms} | All About Pawz`,
      robots: { index: false, follow: true },
    }
  }
  return {
    title: `${destination.title} | All About Pawz`,
    description: destination.description,
    alternates: { canonical: `${SITE_URL}/${slug}` },
  }
}

export default async function FooterDestinationPage({ params }: PageProps) {
  const { slug } = await params

  const destination = footerDestination(slug)
  // No destination: this address matches nothing. It still gets a home,
  // served HERE (200, no redirect, no error page): the shop search for
  // the slug's own words (owner doctrine 2026-10-22). The previous
  // behavior — notFound() — rendered as a bare 500 for every unknown
  // top-level slug (observed live 2026-10-22 and again 2026-10-23:
  // /foo, /nonexistent-xyz-test).
  if (!destination) return <SearchHome query={queryFromSegments([slug])} />

  return (
    <>
      <PageHeader n="INFO" label={destination.title.toUpperCase()} />
      <section className="marble bg-cream px-8 py-20 lg:px-12 lg:py-28">
        <div className="mx-auto max-w-3xl">
          <p className="eyebrow">ALL ABOUT PAWZ</p>
          <h1 className="mt-3 font-display text-[46px] leading-[1.08] text-ink lg:text-[60px]">{destination.title}</h1>
          <p className="mt-6 max-w-2xl text-[15px] leading-[1.85] text-ink-soft">{destination.description}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/docs/help/contact/contact-us" className="btn-gold">CONTACT US <ArrowRight className="ml-2 h-4 w-4" /></Link>
            <Link href="/about" className="btn-ghost">ABOUT ALL ABOUT PAWZ</Link>
          </div>
        </div>
      </section>
    </>
  )
}
