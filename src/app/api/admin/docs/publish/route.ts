import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";
import { getCurrentUser } from "@/lib/auth/server";
import { isMissingTable, DOCS_SCHEMA_MSG } from "@/lib/admin/docs-store";

export const dynamic = "force-dynamic";

// POST /api/admin/docs/publish { article_id, change_note? }
// Draft -> published: sets status + published_at AND inserts a
// doc_article_versions row (version_number = max + 1), atomically.
export async function POST(req: NextRequest) {
  const denied = await requireModuleApi("docs", "write");
  if (denied) return denied;
  const tenant = resolveTenantId(req);
  const b = await req.json().catch(() => ({}));
  const articleId = String(b.article_id || "");
  const changeNote = String(b.change_note || "").trim() || null;
  if (!articleId) return NextResponse.json({ error: "article_id is required." }, { status: 400 });

  let publishedBy: string | null = null;
  try {
    publishedBy = (await getCurrentUser())?.email?.toLowerCase() || null;
  } catch { /* best effort */ }

  try {
    const out = await withPg(async (c) => {
      await c.query("BEGIN");
      try {
        const cur = await c.query(
          `SELECT id, status, title, body FROM public.doc_articles
            WHERE tenant_id = $1 AND id = $2::uuid FOR UPDATE`,
          [tenant, articleId],
        );
        const row = cur.rows[0];
        if (!row) { await c.query("ROLLBACK"); return { error: "Not found.", status: 404 }; }
        if (row.status === "published") { await c.query("ROLLBACK"); return { error: "Already published.", status: 409 }; }

        const vn = await c.query(
          `SELECT COALESCE(MAX(version_number), 0) + 1 AS n
             FROM public.doc_article_versions
            WHERE tenant_id = $1 AND article_id = $2::uuid`,
          [tenant, articleId],
        );
        const versionNumber = Number(vn.rows[0]?.n || 1);

        const upd = await c.query(
          `UPDATE public.doc_articles
              SET status = 'published', published_at = now(), updated_at = now()
            WHERE tenant_id = $1 AND id = $2::uuid
            RETURNING *`,
          [tenant, articleId],
        );
        const ver = await c.query(
          `INSERT INTO public.doc_article_versions
             (tenant_id, article_id, version_number, title, body, change_note, published_by)
           VALUES ($1, $2::uuid, $3, $4, $5, $6, $7)
           RETURNING *`,
          [tenant, articleId, versionNumber, row.title, row.body, changeNote, publishedBy],
        );
        await c.query("COMMIT");
        return { article: upd.rows[0], version: ver.rows[0] };
      } catch (e) {
        await c.query("ROLLBACK").catch(() => {});
        throw e;
      }
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.status });
    return NextResponse.json(out);
  } catch (e) {
    if (isMissingTable(e))
      return NextResponse.json({ error: DOCS_SCHEMA_MSG, missing: true }, { status: 503 });
    return NextResponse.json({ error: "Could not publish the article." }, { status: 500 });
  }
}
