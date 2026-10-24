import type { Metadata } from "next"
import { notFound } from "next/navigation";
import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { PageHeader } from "@/components/site/site-chrome"
import TemplateComposition from "@/components/site/template-composition"
import { footerDestination } from "@/lib/footer-destinations"
import { SITE_URL } from "@/lib/site-url"
import { resolveSiteTenant } from "@/lib/site-tenant"
import { resolveTenantTemplatePage } from "@/lib/site-templates-db"

type PageProps = { params: Promise<{ slug: string }> }

// Tenant template pages (multi-page templates, migration 20261145):
// the extra pages (team, reviews, visit…) of a template a non-master
// tenant has applied to their platform-templated website.
//
// These pages are HOST-DEPENDENT — resolving them reads the request's
// headers and the tenant/template rows — so they live on this
// dedicated dynamic route, NOT in (site)/[slug]. Keeping them there
// cost every unknown slug on the platform its ISR generation (the
// 2026-10-23 root-500). The proxy resolves a tenant host's slug
// against the tenant's published template at the edge and rewrites
// exactly those slugs here; this route re-resolves server-side (the
// proxy check is a routing decision, this render is the authority).
//
// Fallback ladder is the [slug] route's own: tenant template page,
// else footer destination, else the search home — a miss here still
// resolves to a home, never an error page (owner doctrine 2026-10-22).
export const dynamic = "force-dynamic"

async function resolvePage(slug: string) {
  const tenant = await resolveSiteTenant()
  const tenantPage = await resolveTenantTemplatePage(tenant, slug)
  return { tenant, tenantPage }
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const { tenant, tenantPage } = await resolvePage(slug)
  if (tenantPage) {
    return {
      title: `${tenantPage.page.title} | ${tenant.name}`,
      alternates: { canonical: `${SITE_URL}/${slug}` },
    }
  }
  const destination = footerDestination(slug)
  if (!destination) {
    // No tenant page and no destination: no such page. Owner ruling 2026-10-23 (revokes the 2026-10-22 no-404 doctrine): an address that matches nothing is GONE - a true 404. No search page served in its place, no redirect.
    return {
      title: "Page not found | All About Pawz",
      robots: { index: false, follow: false },
    }
  }
  return {
    title: `${destination.title} | All About Pawz`,
    description: destination.description,
    alternates: { canonical: `${SITE_URL}/${slug}` },
  }
}

export default async function TenantTemplatePage({ params }: PageProps) {
  const { slug } = await params

  const { tenant, tenantPage } = await resolvePage(slug)
  if (tenantPage) {
    return (
      <TemplateComposition
        tenant={tenant}
        template={tenantPage.template}
        blocks={tenantPage.page.blocks}
      />
    )
  }

  const destination = footerDestination(slug)
  // No tenant page and no destination: no such page. Owner ruling 2026-10-23 (revokes the 2026-10-22 no-404 doctrine): an address that matches nothing is GONE - a true 404. No search page served in its place, no redirect.
  if (!destination) notFound()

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
