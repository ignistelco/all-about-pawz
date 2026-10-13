import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";
import { isMissingTable, DOCS_SCHEMA_MSG, slugify } from "@/lib/admin/docs-store";

export const dynamic = "force-dynamic";

// GET /api/admin/docs/articles -> { articles: [...] } (all statuses),
// each row carrying its section + domain for the admin tree.
export async function GET(req: NextRequest) {
  const denied = await requireModuleApi("docs", "read");
  if (denied) return denied;
  const tenant = resolveTenantId(req);
  try {
    const rows = await withPg(async (c) => {
      const { rows } = await c.query(
        `SELECT a.*,
                s.number AS section_number, s.title AS section_title, s.slug AS section_slug,
                d.slug AS domain_slug, d.title AS domain_title, d.number AS domain_number
           FROM public.doc_articles a
           LEFT JOIN public.doc_sections s ON s.id = a.section_id AND s.tenant_id = a.tenant_id
           LEFT JOIN public.doc_domains d ON d.id = s.domain_id AND d.tenant_id = a.tenant_id
          WHERE a.tenant_id = $1
          ORDER BY d.sort NULLS LAST, s.sort NULLS LAST, a.sort NULLS LAST, a.title`,
        [tenant],
      );
      return rows;
    });
    if (!rows) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json({ articles: rows });
  } catch (e) {
    if (isMissingTable(e))
      return NextResponse.json({ error: DOCS_SCHEMA_MSG, missing: true }, { status: 503 });
    return NextResponse.json({ error: "Could not load articles." }, { status: 500 });
  }
}

// POST /api/admin/docs/articles -> creates a draft article.
export async function POST(req: NextRequest) {
  const denied = await requireModuleApi("docs", "write");
  if (denied) return denied;
  const tenant = resolveTenantId(req);
  const b = await req.json().catch(() => ({}));
  const title = String(b.title || "").trim();
  const slug = slugify(String(b.slug || b.title || ""));
  if (!title) return NextResponse.json({ error: "Title is required." }, { status: 400 });
  if (!slug) return NextResponse.json({ error: "Slug is required." }, { status: 400 });

  const contentType = b.content_type === "tooltip" ? "tooltip" : "article";
  try {
    const out = await withPg(async (c) => {
      const { rows } = await c.query(
        `INSERT INTO public.doc_articles
           (tenant_id, section_id, number, title, slug, audience_slug, content_type, status, body, keywords, portal_link, sort)
         VALUES ($1, NULLIF($2,'')::uuid, NULLIF($3,''), $4, $5, COALESCE(NULLIF($6,''),'buyer'), $7, 'draft',
                 $8, NULLIF($9,''), NULLIF($10,''), COALESCE($11, 0))
         RETURNING *`,
        [
          tenant,
          b.section_id || "",
          b.number || "",
          title,
          slug,
          b.audience_slug || "",
          contentType,
          b.body ?? null,
          b.keywords || "",
          b.portal_link || "",
          Number.isFinite(+b.sort) ? +b.sort : 0,
        ],
      );
      return rows[0];
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json({ article: out }, { status: 201 });
  } catch (e: any) {
    if (isMissingTable(e))
      return NextResponse.json({ error: DOCS_SCHEMA_MSG, missing: true }, { status: 503 });
    if (e?.code === "23505")
      return NextResponse.json({ error: "That slug is already taken for this tenant." }, { status: 409 });
    return NextResponse.json({ error: "Could not create the article." }, { status: 500 });
  }
}
