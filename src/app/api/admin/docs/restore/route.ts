import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";
import { isMissingTable, DOCS_SCHEMA_MSG } from "@/lib/admin/docs-store";

export const dynamic = "force-dynamic";

// POST /api/admin/docs/restore { article_id, version_id }
// Restores a past version INTO A NEW DRAFT: the article's title/body are
// replaced and status returns to 'draft'. The version rows are never
// rewritten — the next publish creates a new version row on top.
export async function POST(req: NextRequest) {
  const denied = await requireModuleApi("docs", "write");
  if (denied) return denied;
  const tenant = resolveTenantId(req);
  const b = await req.json().catch(() => ({}));
  const articleId = String(b.article_id || "");
  const versionId = String(b.version_id || "");
  if (!articleId || !versionId)
    return NextResponse.json({ error: "article_id and version_id are required." }, { status: 400 });

  try {
    const out = await withPg(async (c) => {
      const v = await c.query(
        `SELECT title, body FROM public.doc_article_versions
          WHERE tenant_id = $1 AND id = $2::uuid AND article_id = $3::uuid`,
        [tenant, versionId, articleId],
      );
      const ver = v.rows[0];
      if (!ver) return { notFound: true as const };
      const { rows } = await c.query(
        `UPDATE public.doc_articles
            SET title = $3, body = $4, status = 'draft', updated_at = now()
          WHERE tenant_id = $1 AND id = $2::uuid
          RETURNING *`,
        [tenant, articleId, ver.title, ver.body],
      );
      return { article: rows[0] ?? null };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("notFound" in out || !out.article)
      return NextResponse.json({ error: "Version not found." }, { status: 404 });
    return NextResponse.json({ article: out.article });
  } catch (e) {
    if (isMissingTable(e))
      return NextResponse.json({ error: DOCS_SCHEMA_MSG, missing: true }, { status: 503 });
    return NextResponse.json({ error: "Could not restore the version." }, { status: 500 });
  }
}
