import { buildSitemap } from "@/lib/shop/sitemap-source"
import { cached } from "@/lib/cache"

// ---------------------------------------------------------------------------
// /sitemap.xml — served by an explicit route handler (instead of the
// app/sitemap.ts metadata convention) because the site ALSO ships a
// human-readable HTML sitemap page at /sitemap. Next.js rejects the
// combination "page at /sitemap + metadata file sitemap.ts" (route
// conflict); this handler keeps the exact same URL Search Console knows.
//
// SINGLE SOURCE OF TRUTH: both /sitemap.xml (this route) and /sitemap
// (the HTML page) read from the same buildSitemap() function in
// src/lib/shop/sitemap-source.ts. One source, two renderings — they
// never drift.
//
// Tier 1 — v_sitemap view: when the Pet Supply Taxonomy SQL is applied,
//   the database publishes a v_sitemap view that generates URLs from
//   every published taxonomy node, brand page, product, and related-
//   search page, split by animal. buildSitemap() queries it directly.
// Tier 2 — taxonomy fallback: before the taxonomy SQL is
//   applied, buildSitemap() builds entries from flattenTaxonomyDb
//   (taxonomy_nodes) + getProducts + getMerchCollections.
// Tier 3 — static routes + location pages + policies: always present.
//
// Hygiene: only 200-status indexable URLs go in. No filter-param URLs
// (filter state is query-string only, never a route). Known redirecting
// URLs are excluded (Phase 2 populates KNOWN_REDIRECT_PATHS).
// ---------------------------------------------------------------------------

// Rendered on request, never during `next build`: the product-slug query
// (12.8k enterprise items) plus catalog resolvers exceed Vercel's 60s
// static-generation limit and failed every deploy. The CDN cache header
// below keeps it cheap — Google still sees a fast, cached /sitemap.xml.
export const dynamic = "force-dynamic"

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
}

export async function GET() {
  // In-process cache (6h): the full build walks the live taxonomy + the
  // product catalog (the 18k-URL sweep) and can take a minute on a cold
  // pooler — the first hit pays it, every hit after is instant. The XML
  // body is byte-stable for the cache window, so the string itself is
  // cached rather than the entry list.
  const xml = await cached(
    "sitemap:xml:v2",
    6 * 3600_000,
    async () =>
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
      (await buildSitemap())
        .map(
          (e) =>
            `  <url>\n` +
            `    <loc>${esc(e.loc)}</loc>\n` +
            `    <lastmod>${e.lastModified.toISOString()}</lastmod>\n` +
            `    <changefreq>${e.changeFrequency}</changefreq>\n` +
            `    <priority>${e.priority.toFixed(1)}</priority>\n` +
            `  </url>`,
        )
        .join("\n") +
      "\n</urlset>\n",
  )

  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml",
      "Cache-Control": "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400",
    },
  })
}
