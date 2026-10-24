import { permanentRedirect } from 'next/navigation';
import { DesignChrome } from '@/components/site/design-chrome';
import { SearchHome, queryFromSegments } from '@/components/site/shop/search-home';
import { getAllSlugs, getProductCategoryPaths } from '@/lib/pawzsly-u/taxonomy-data';

// ---------------------------------------------------------------------------
// Legacy root-level learning URLs — REDIRECTOR + LAST-RESORT HOME
// (Pawzsly U unification; owner doctrine 2026-10-22).
//
// This catch-all used to RENDER the whole article library at root URLs
// (/<slug>, /<category>/<subcategory>) — a second full copy of the library
// alongside /guides/* and /pawzsly-u/memphis/*. The library now lives in one
// place: /pawzsly-u. Every URL this route ever served 308s to the article's
// canonical home there (matched by slug / category path).
//
// As the root-level catch-all it is also where every path that matches
// NO route at all lands. Those used to 404; under the owner's doctrine
// (no 404 pages — everything routes and has a home) they now serve the
// shop search for the path's own words, in place, inside the global
// chrome — the same fallback the root not-found boundary used to
// render an error for.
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

  if (slug.length === 1) {
    const single = slug[0] === BOWLS_DISHES_ALIAS ? 'bowls-and-dishes' : slug[0];
    if (KNOWN_SINGLE_SLUGS.has(single)) {
      permanentRedirect(`/pet-education/${single}`);
    }
  } else {
    const path = `/${slug.join('/')}`;
    if (KNOWN_CATEGORY_PATHS.has(path)) {
      permanentRedirect(`/pet-education${path}`);
    }
  }

  // Never a learning page (or no route anywhere matched): the search
  // home, served at this address — 200, no redirect, no error page.
  return (
    <DesignChrome>
      <SearchHome query={queryFromSegments(slug)} />
    </DesignChrome>
  );
}
