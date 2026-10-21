import { notFound, permanentRedirect } from 'next/navigation';
import { getAllSlugs, getProductCategoryPaths } from '@/lib/pawzsly-u/taxonomy-data';

// ---------------------------------------------------------------------------
// Legacy root-level learning URLs — REDIRECTOR ONLY (Pawzsly U unification).
//
// This catch-all used to RENDER the whole article library at root URLs
// (/<slug>, /<category>/<subcategory>) — a second full copy of the library
// alongside /guides/* and /pawzsly-u/memphis/*. The library now lives in one
// place: /pawzsly-u. Every URL this route ever served 308s to the article's
// canonical home there (matched by slug / category path); anything that was
// never a learning page still 404s, exactly as the old allowlist behaved.
// ---------------------------------------------------------------------------

const KNOWN_SINGLE_SLUGS = new Set(getAllSlugs());
const KNOWN_CATEGORY_PATHS = new Set(getProductCategoryPaths());
// Legacy alias getGuideDataBySlug maps onto bowls-and-dishes.
const BOWLS_DISHES_ALIAS = 'bowls-dishes';

// No build-time prerendering (Redesign branch, Oct 21): this route's
// static params walked the entire taxonomy tree (~1,700 static pages
// per build across the app), and any slow-DB build died on export
// timeouts. Pages render on first visit and cache via ISR — the
// products/[slug] pattern.
export const dynamicParams = true
export const revalidate = 86400

export async function generateStaticParams() {
  return []
}

export default async function LegacyEducationRedirect({
  params,
}: {
  params: Promise<{ slug: string[] }>;
}) {
  const { slug } = await params;
  if (!slug.length) notFound();

  if (slug.length === 1) {
    const single = slug[0] === BOWLS_DISHES_ALIAS ? 'bowls-and-dishes' : slug[0];
    if (KNOWN_SINGLE_SLUGS.has(single)) {
      permanentRedirect(`/pet-education/${single}`);
    }
    notFound();
  }

  const path = `/${slug.join('/')}`;
  if (KNOWN_CATEGORY_PATHS.has(path)) {
    permanentRedirect(`/pet-education${path}`);
  }
  notFound();
}
