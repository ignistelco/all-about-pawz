import { NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// GET /api/seller/docs — the seller help library. Two published stores
// feed it, merged by slug (landing reconciliation of the seller §14 wave
// and the authoring-spec S2 repoint, 2026-10-16):
//   1. The Document Center doc store (S2): doc_articles with
//      audience_slug='seller', status='published' — authored in
//      /admin/docs. This is the authoring surface of record and WINS on
//      slug collisions. S4 shadowing applies inside it: a tenant article
//      shadows the master-tenant article with the same slug; master rows
//      are never mutated by tenant authoring.
//   2. The seeded seller library (seller_doc_articles, grouped by
//      seller_doc_domains — the 18 §14 how-to groups, 25 articles seeded
//      by migration 20261094): fills every slug the doc store does not
//      carry, so the seeded library keeps serving until the same content
//      is authored into the Document Center.
// Both queries are tenant-scoped and published-only; the seller docs
// pages render exactly what this returns — no placeholder categories.
export async function GET() {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant } = sc.ctx;

    const out = await withPg(async (c) => {
      const master = await c.query(
        `SELECT id::text AS master_id FROM public.tenants
          WHERE slug = 'all-about-pawz' LIMIT 1`,
      ).catch(() => ({ rows: [] as any[] }));
      const masterId = master.rows[0]?.master_id ?? null;

      const docRes = await c.query(
        `SELECT a.id, a.title, a.slug, a.body, a.sort AS sort_order, a.updated_at,
                d.name AS domain_name, d.slug AS domain_slug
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
      ).catch(() => ({ rows: [] as any[] }));

      const legacyRes = await c.query(
        `SELECT a.id, a.title, a.slug, a.body, a.sort_order, a.updated_at,
                d.name AS domain_name, d.slug AS domain_slug
           FROM public.seller_doc_articles a
           LEFT JOIN public.seller_doc_domains d ON d.id = a.domain_id
          WHERE a.tenant_id = $1 AND a.status = 'published'
          ORDER BY d.sort_order ASC NULLS LAST, a.sort_order ASC, a.title ASC`,
        [tenant],
      ).catch(() => ({ rows: [] as any[] }));

      const seen = new Set<string>();
      const articles: any[] = [];
      for (const row of [...docRes.rows, ...legacyRes.rows]) {
        const slug = String((row as any).slug ?? "");
        if (slug && seen.has(slug)) continue;
        if (slug) seen.add(slug);
        articles.push(row);
      }
      return { articles };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load docs" },
      { status: 500 },
    );
  }
}
