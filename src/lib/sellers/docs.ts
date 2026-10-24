// ---------------------------------------------------------------------------
// sellers/docs.ts — the seller help library (§14), merged from the two
// published stores. Extracted from GET /api/seller/docs (2026-10-23,
// Seller Center census) so the API route and the /seller/docs server
// pages read the SAME merged library:
//
//   1. The Document Center doc store: doc_articles with
//      audience_slug='seller', status='published' — authored in
//      /admin/docs, the authoring surface of record. WINS on slug
//      collisions. S4 shadowing applies: a tenant article shadows the
//      master-tenant article with the same slug.
//   2. The seeded seller library: seller_doc_articles grouped by
//      seller_doc_domains — the 18 §14 how-to groups (migration
//      20261094) — fills every slug the doc store does not carry.
//
// Both queries are tenant-scoped and published-only. Returns null when
// the database is unreachable so callers can fall back honestly (the
// docs pages fall back to the compiled library; the API answers 503).
// ---------------------------------------------------------------------------

import { withPg } from "@/lib/crm/enterprise";

export interface SellerDocArticle {
  slug: string;
  title: string;
  body: string;
  domain_name: string | null;
  domain_slug: string | null;
  updated_at: string | null;
}

export async function fetchSellerDocs(
  tenant: string,
): Promise<SellerDocArticle[] | null> {
  const out = await withPg(async (c) => {
    const master = await c.query(
      `SELECT id::text AS master_id FROM public.tenants
        WHERE slug = 'all-about-pawz' LIMIT 1`,
    );
    const masterId = master.rows[0]?.master_id ?? null;

    const docRes = await c.query(
      `SELECT a.slug, a.title, a.body, a.updated_at,
              d.title AS domain_name, d.slug AS domain_slug
         FROM public.doc_articles a
         LEFT JOIN public.doc_sections s ON s.id = a.section_id
         LEFT JOIN public.doc_domains d ON d.id = s.domain_id
        WHERE a.audience_slug = 'seller' AND a.status = 'published'
          AND (a.tenant_id = $1
               OR ($2::uuid IS NOT NULL AND a.tenant_id = $2::uuid
                   AND NOT EXISTS (
                     SELECT 1 FROM public.doc_articles t
                      WHERE t.tenant_id = $1 AND t.audience_slug = 'seller'
                        AND t.status = 'published' AND t.slug = a.slug)))
        ORDER BY a.sort ASC NULLS LAST, a.title ASC`,
      [tenant, masterId],
    );

    const legacyRes = await c.query(
      `SELECT a.slug, a.title, a.body, a.updated_at,
              d.name AS domain_name, d.slug AS domain_slug
         FROM public.seller_doc_articles a
         LEFT JOIN public.seller_doc_domains d ON d.id = a.domain_id
        WHERE a.tenant_id = $1 AND a.status = 'published'
        ORDER BY d.sort_order ASC NULLS LAST, a.sort_order ASC, a.title ASC`,
      [tenant],
    );

    const seen = new Set<string>();
    const articles: SellerDocArticle[] = [];
    for (const row of [...docRes.rows, ...legacyRes.rows]) {
      const slug = String((row as SellerDocArticle).slug ?? "");
      if (!slug || seen.has(slug)) continue;
      seen.add(slug);
      articles.push(row as SellerDocArticle);
    }
    return articles;
  });
  return out ?? null;
}

/** Group merged articles by their domain (the §14 how-to groups),
 * preserving first-appearance order. Articles with no domain land in
 * the "Seller Center" group. */
export function groupSellerDocs(
  articles: SellerDocArticle[],
): { sectionTitle: string; articles: SellerDocArticle[] }[] {
  const groups = new Map<string, { sectionTitle: string; articles: SellerDocArticle[] }>();
  for (const a of articles) {
    const title = a.domain_name || "Seller Center";
    const g = groups.get(title) ?? { sectionTitle: title, articles: [] };
    g.articles.push(a);
    groups.set(title, g);
  }
  return [...groups.values()];
}
