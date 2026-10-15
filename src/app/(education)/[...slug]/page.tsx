import { notFound, permanentRedirect } from 'next/navigation';
import { getAllSlugs, getProductCategoryPaths } from '@/lib/seopages/taxonomy-data';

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

export async function generateStaticParams() {
  const guideParams = getAllSlugs().map((slug) => ({ slug: [slug] }));
  const categoryParams = getProductCategoryPaths()
    .map((path) => path.split('/').filter(Boolean))
    .filter((segments) => segments.length > 1)
    .map((segments) => ({ slug: segments }));
  return [...guideParams, ...categoryParams];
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
      permanentRedirect(`/pawzsly-u/${single}`);
    }
    notFound();
  }

  const path = `/${slug.join('/')}`;
  if (KNOWN_CATEGORY_PATHS.has(path)) {
    permanentRedirect(`/pawzsly-u${path}`);
  }
  notFound();
}
