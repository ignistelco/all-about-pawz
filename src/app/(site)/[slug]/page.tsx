import type { Metadata } from "next"
import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { SearchHome, queryFromSegments } from "@/components/site/shop/search-home"
import { PageHeader } from "@/components/site/site-chrome"
import TemplateComposition from "@/components/site/template-composition"
import { footerDestination } from "@/lib/footer-destinations"
import { SITE_URL } from "@/lib/site-url"
import { resolveSiteTenant, isDynamicBailout } from "@/lib/site-tenant"
import { resolveTenantTemplatePage } from "@/lib/site-templates-db"

type PageProps = { params: Promise<{ slug: string }> }

// No build-time prerendering: these destination pages read the database
// (tenant + template resolution), and a database timeout during static
// generation fails the ENTIRE build (Oct 21: /pet-insurance export error
// killed three deploys).
//
// FORCE-DYNAMIC (2026-10-23): this route used to render on first visit
// and cache via ISR, but tenant resolution reads headers() (the host),
// and during ISR generation that throws Next's dynamic-server-usage
// bailout. With the bailout rethrown (site-tenant + the resolver
// wrapper both rethrow isDynamicBailout) the request is supposed to
// convert to dynamic rendering — in production it still failed every
// fresh generation with the bare platform 500 (Sentry ALLABOUTPAWZ-9;
// verified across three builds). The route therefore renders
// dynamically, full stop: headers() is legal, tenant template pages
// and footer destinations render per request (tenant resolution is
// in-memory cached), and an unmatched slug serves the search home.
// No static generation is attempted, so the Oct 21 build-export
// hazard does not return.
export const dynamic = "force-dynamic"
export const dynamicParams = true

export async function generateStaticParams() {
  return []
}

// Tenant/template resolution must never 500 this route: it is the
// catch-all for every single-segment URL, so a resolver throw turns
// EVERY unknown slug into a 500 instead of a home (observed live
// 2026-10-22: /foo, /12345, /zzz.html all 500 while two-segment
// unknowns 404'd correctly). On any failure the route falls back to
// the platform behavior — footer destination, else the search home. The
// master site has no tenant template pages, so the fallback loses
// nothing there; a tenant domain under DB pressure degrades to the
// same fallback instead of an error page.
//
// The resolution is also TIME-BOXED (2026-10-23): the resolvers read
// PostgREST with the global fetch, which carries no timeout — under
// database saturation a read can hang instead of failing, and a hung
// await inside a serverless invocation ends as the platform's generic
// 500, the exact symptom that kept recurring on unknown top-level
// URLs. A slow resolution now loses the race and the route answers
// from the platform fallback (footer destination, else the search
// home) within the box; healthy reads land in tens of milliseconds,
// far inside it, so tenant template pages are unaffected in normal
// operation.
const TENANT_RESOLUTION_TIMEOUT_MS = 2500

async function resolveTenantPageSafe(slug: string) {
  const resolution = (async () => {
    const tenant = await resolveSiteTenant()
    const tenantPage = await resolveTenantTemplatePage(tenant, slug)
    return { tenant, tenantPage }
  })()
  const timeBox = new Promise<null>((resolve) =>
    setTimeout(() => resolve(null), TENANT_RESOLUTION_TIMEOUT_MS),
  )
  try {
    return await Promise.race([resolution, timeBox])
  } catch (err) {
    // The dynamic-server-usage bailout is not a resolution failure:
    // swallowing it makes Next fail the whole generation with the
    // static-to-dynamic error (the bare-500 this route shipped for
    // every unmatched slug). Rethrow so the request renders
    // dynamically instead.
    if (isDynamicBailout(err)) throw err
    console.error("[slug] tenant template resolution failed:", err)
    return null
  }
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  // Tenant template page first: on a franchise tenant's domain, a page
  // of their applied multi-page template owns its slug.
  const resolved = await resolveTenantPageSafe(slug)
  if (resolved?.tenantPage) {
    return {
      title: `${resolved.tenantPage.page.title} | ${resolved.tenant.name}`,
      alternates: { canonical: `${SITE_URL}/${slug}` },
    }
  }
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

  // Tenant template pages (multi-page templates, migration 20261145):
  // a non-master tenant in template mode whose applied template defines
  // this slug renders that page's composition here — this is how a
  // template's extra pages (team, reviews, visit…) live on the tenant's
  // domain. Everything else keeps the platform behavior below exactly.
  const resolved = await resolveTenantPageSafe(slug)
  if (resolved?.tenantPage) {
    return (
      <TemplateComposition
        tenant={resolved.tenant}
        template={resolved.tenantPage.template}
        blocks={resolved.tenantPage.page.blocks}
      />
    )
  }

  const destination = footerDestination(slug)
  // No destination and no tenant page: this address matches nothing.
  // It still gets a home, served HERE (200, no redirect, no error
  // page): the shop search for the slug's own words (owner doctrine
  // 2026-10-22). The previous behavior — notFound() — rendered as a
  // bare 500 for every unknown top-level slug (observed live
  // 2026-10-22 and again 2026-10-23: /foo, /nonexistent-xyz-test).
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
