import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowRight } from "lucide-react"
import { PageHeader } from "@/components/site/site-chrome"
import TemplateComposition from "@/components/site/template-composition"
import { footerDestination } from "@/lib/footer-destinations"
import { SITE_URL } from "@/lib/site-url"
import { resolveSiteTenant } from "@/lib/site-tenant"
import { resolveTenantTemplatePage } from "@/lib/site-templates-db"

type PageProps = { params: Promise<{ slug: string }> }

// No build-time prerendering: these destination pages read the database
// (tenant + template resolution), and a database timeout during static
// generation fails the ENTIRE build (Oct 21: /pet-insurance export error
// killed three deploys). Pages render on first visit and cache via ISR,
// the same pattern as products/[slug].
export const dynamicParams = true
export const revalidate = 3600

export async function generateStaticParams() {
  return []
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  // Tenant template page first: on a franchise tenant's domain, a page
  // of their applied multi-page template owns its slug.
  const tenant = await resolveSiteTenant()
  const tenantPage = await resolveTenantTemplatePage(tenant, slug)
  if (tenantPage) {
    return {
      title: `${tenantPage.page.title} | ${tenant.name}`,
      alternates: { canonical: `${SITE_URL}/${slug}` },
    }
  }
  const destination = footerDestination(slug)
  if (!destination) return {}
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
  const tenant = await resolveSiteTenant()
  const tenantPage = await resolveTenantTemplatePage(tenant, slug)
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
