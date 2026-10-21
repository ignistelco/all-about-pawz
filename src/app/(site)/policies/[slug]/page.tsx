import { permanentRedirect } from "next/navigation"
import { libraryPolicyBySlug } from "@/lib/library/reading"

// /policies/[slug] — RETIRED (owner ruling 2026-10-20): the standalone
// policy pages are gone. Legal & Policies live in the Help Center under
// /docs/legal/<section>/<article>, and every legacy /policies URL 308s
// to its article there:
//   1. LEGACY_MAP — the old public slugs (incl. the salon house-rule
//      stubs, whose full texts never shipped on the old pages) mapped
//      by hand to the Help Center article that carries the subject.
//   2. Any other slug that names a Legal article in the Help Center
//      index (the old index listed the whole policy corpus by bare
//      slug) resolves to that article's canonical Help Center URL.
//   3. Anything else lands on the Legal home — never a 404, never the
//      old page.

const LEGAL_HOME = "/docs/legal"

const LEGACY_MAP: Record<string, string> = {
  "terms-of-use": "/docs/legal/everyone/terms-of-use",
  // The old route sent the bare "Terms of Service" to the telemedicine
  // instrument; keep that destination, at its Help Center home.
  "terms-of-service": "/docs/legal/everyone/telemedicine-terms-of-service",
  "telemedicine-terms-of-service": "/docs/legal/everyone/telemedicine-terms-of-service",
  "selling-terms-of-service": "/docs/legal/sellers/selling-terms-of-service",
  "privacy-policy": "/docs/legal/everyone/privacy-policy",
  "privacy-choices": "/docs/legal/everyone/privacy-policy",
  accessibility: "/docs/legal/everyone/accessibility-policy",
  "refunds-returns": "/docs/legal/everyone/returns-and-refunds-policy",
  "shipping-delivery": "/docs/legal/everyone/shipping-and-delivery-policy",
  // Salon house rules — the old pages were placeholder stubs; the real
  // policies live in the Help Center's groomers section.
  cancellations: "/docs/legal/groomers/booking-cancellation-and-no-show",
  "late-arrivals": "/docs/legal/groomers/booking-cancellation-and-no-show",
  "matted-coats": "/docs/legal/groomers/pet-safety-and-handling",
  vaccinations: "/docs/legal/groomers/vaccination-requirements",
  // Company page, not a legal instrument — no Help Center article.
  sustainability: LEGAL_HOME,
}

/** Bare slug -> its Help Center legal article path, from the library. */
function helpCenterLegalPath(slug: string): string | null {
  const doc = libraryPolicyBySlug(slug)
  return doc ? `/docs/legal/${doc.sectionSlug}/${doc.slug}` : null
}

export default async function PolicyRedirect({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  permanentRedirect(LEGACY_MAP[slug] ?? helpCenterLegalPath(slug) ?? LEGAL_HOME)
}
