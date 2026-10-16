import { NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// GET /api/seller/docs — the seller help library (seller_doc_articles,
// grouped by their seller doc domain). Published articles for the
// tenant only; the seller docs page renders exactly what the platform has
// published for sellers — no placeholder categories.
//
// Domain mapping (§14): an article's group is its domain_id →
// public.seller_doc_domains (the seller library's own domain store:
// id, tenant_id, name, slug, sort_order — verified live 2026-10-16;
// it held 0 rows until the 20261081 seed). The previous join read
// public.doc_domains — the Document Center's four generic domains
// (api / legal / help / operations) — which are not the seller
// library's 18 how-to groups, so seeded seller articles could never
// have grouped under their own headings through it. "Published" =
// status 'published' on the article row, scoped to the caller's
// tenant.
export async function GET() {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant } = sc.ctx;

    const out = await withPg(async (c) => {
      const res = await c.query(
        `SELECT a.id, a.title, a.slug, a.body, a.sort_order, a.updated_at,
                d.name AS domain_name, d.slug AS domain_slug
           FROM public.seller_doc_articles a
           LEFT JOIN public.seller_doc_domains d ON d.id = a.domain_id
          WHERE a.tenant_id = $1 AND a.status = 'published'
          ORDER BY d.sort_order ASC NULLS LAST, a.sort_order ASC, a.title ASC`,
        [tenant],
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
