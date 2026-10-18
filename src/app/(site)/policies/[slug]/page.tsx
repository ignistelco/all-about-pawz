import Link from "next/link"
import { notFound, permanentRedirect } from "next/navigation"
import type { Metadata } from "next"
import { Plus } from "lucide-react"
import { Divider } from "@/components/site/brand"
import { PageHeader } from "@/components/site/site-chrome"
import { SITE_URL } from "@/lib/site-url"
import { legalDocumentBySlug } from "@/lib/legal-documents"
import { findSeoCopy } from "@/lib/shop/seo-copy"
import { libraryPolicies, libraryPolicyBySlug, type LibraryDoc } from "@/lib/library/reading"
import { DocumentBody, DocumentToc } from "@/components/documents/document-body"

// /policies/[slug] — one policy, rendered from the compiled document
// library bundle (src/lib/library): reading is code, never a runtime
// database fetch, so the full text is in the server-rendered HTML and
// policy-to-policy navigation is instant (owner ruling 2026-10-18).
// Library slugs are the canonical policy URLs; the legacy salon slugs
// below keep resolving to the same instruments.

export function policySlug(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
}

/** Legacy public slugs that name a library instrument under a shorter slug. */
const LEGACY_ALIASES: Record<string, string> = {
  "shipping-delivery": "shipping-and-delivery-policy",
  "refunds-returns": "returns-and-refunds-policy",
  accessibility: "accessibility-policy",
}

interface ResolvedPolicy {
  slug: string
  title: string
  body: string
  sectionNumber?: string
}

function resolveLibrary(slug: string): ResolvedPolicy | null {
  const doc = libraryPolicyBySlug(slug) ?? libraryPolicyBySlug(LEGACY_ALIASES[slug] ?? "")
  if (!doc) return null
  return { slug, title: doc.title, body: doc.body, sectionNumber: doc.sectionNumber }
}

// Privacy Choices ships with approved copy in the SEO copy library.
function privacyChoicesBody(slug: string) {
  if (slug !== "privacy-choices") return null
  const copy = findSeoCopy("/policies/privacy-choices")
  return copy ? copy.copyParagraphs.join("\n") : null
}

function unpublishedDocument(slug: string): ResolvedPolicy | null {
  const document = legalDocumentBySlug(slug)
  if (!document) return null
  return {
    slug,
    title: document.title,
    body: document.body ?? privacyChoicesBody(slug) ?? `${document.description}\n\nThe full text of this document is available on request from support@aapawz.com.`,
  }
}

function resolvePolicy(slug: string): ResolvedPolicy | null {
  return resolveLibrary(slug) ?? unpublishedDocument(slug)
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  if (slug === "terms-of-service") {
    return { title: "Telemedicine Terms of Service | All About Pawz", alternates: { canonical: `/policies/telemedicine-terms-of-service` } }
  }
  const policy = resolvePolicy(slug)
  return {
    title: policy ? `${policy.title} | All About Pawz` : "Policy | All About Pawz",
    description: policy?.body?.replace(/\*\*/g, "").slice(0, 150) || "All About Pawz policies.",
    alternates: { canonical: `/policies/${slug}` },
    openGraph: {
      url: `${SITE_URL}/policies/${slug}`,
      type: "article",
    },
  }
}

export default async function PolicyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  // Instrument separation (owner ruling 2026-10-18): the bare title
  // "Terms of Service" belongs to the telemedicine service's instrument.
  // The global agreement is the Terms of Use; the telemedicine instrument
  // is published under its own name. The legacy URL keeps resolving —
  // to the instrument its title names.
  if (slug === "terms-of-service") permanentRedirect("/policies/telemedicine-terms-of-service")

  const policy = resolvePolicy(slug)
  if (!policy) notFound()

  const all = libraryPolicies()
  const sameSection = policy.sectionNumber
    ? all.filter((d: LibraryDoc) => d.sectionNumber === policy.sectionNumber && d.slug !== slug)
    : []
  const others = (sameSection.length >= 4 ? sameSection : [...sameSection, ...all.filter((d) => d.sectionNumber !== policy.sectionNumber && d.slug !== slug)]).slice(0, 8)

  return (
    <>
      <PageHeader n="11" label="POLICIES" />

      {/* POLICY — spacious single-column reading page. */}
      <section className="marble bg-cream px-8 py-16 lg:px-12 lg:py-20">
        <div className="mx-auto max-w-[640px]">
          <p className="eyebrow">HOUSE RULES</p>
          <h1 className="mt-3 font-display text-[38px] leading-[1.1] text-ink lg:text-[46px]">{policy.title}</h1>
          <div className="mt-6"><Divider /></div>
          <div className="mt-8">
            <DocumentToc body={policy.body || ""} className="mb-8" />
            <DocumentBody body={policy.body || ""} tone="site" />
          </div>
          <div className="mt-10 flex flex-wrap items-center gap-4">
            <Link href="/book" className="btn-gold">BOOK A VISIT</Link>
            <Link href="/policies" className="btn-ghost">BACK TO POLICIES</Link>
          </div>
        </div>
      </section>

      {/* OTHER POLICIES — the same thin clickable-box band from the FAQ page. */}
      {others.length > 0 && (
        <section className="bg-ink px-8 py-8 lg:px-12">
          <p className="eyebrow-dark">MORE HOUSE RULES</p>
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {others.map((p) => (
              <Link
                key={p.slug}
                href={`/policies/${p.slug}`}
                className="group flex items-center justify-between gap-4 border border-gold/25 px-6 py-5 transition-colors hover:border-gold-deep hover:bg-gold/5"
              >
                <div>
                  <p className="text-[10.5px] font-bold tracking-[0.18em] text-gold">{p.title}</p>
                  <p className="mt-1.5 text-[11px] leading-[1.6] text-on-dark-muted">Read the policy</p>
                </div>
                <Plus className="h-4 w-4 shrink-0 text-gold transition-transform duration-300 group-hover:rotate-45" strokeWidth={1.8} />
              </Link>
            ))}
          </div>
        </section>
      )}
    </>
  )
}
