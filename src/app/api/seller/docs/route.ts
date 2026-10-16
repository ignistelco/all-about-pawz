import { NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// GET /api/seller/docs — the seller help library (S2, franchise-authoring
// spec): the Document Center doc store, filtered to the seller audience —
// doc_articles(audience_slug='seller', status='published') for the
// seller's tenant, grouped by their Document Center domain via the
// article's section. Authored in /admin/docs like everything else; the
// old seller_doc_articles table (0 rows, never had a writer) is retired
// as a store — nothing reads or writes it after this repoint.
// S4 shadowing: a tenant-authored seller article with the same slug as a
// master-tenant article shadows the master copy for this tenant (the
// tenant list is read first; master rows fill slugs the tenant has not
// shadowed). Master rows are never mutated by tenant authoring.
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
      const res = await c.query(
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
      );
      return { articles: res.rows };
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
