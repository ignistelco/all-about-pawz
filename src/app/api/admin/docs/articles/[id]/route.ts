import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";
import { isMissingTable, DOCS_SCHEMA_MSG, slugify } from "@/lib/admin/docs-store";

export const dynamic = "force-dynamic";

const EDITABLE = [
  "title", "slug", "number", "section_id", "audience_slug",
  "content_type", "body", "keywords", "portal_link", "sort",
] as const;

// GET /api/admin/docs/articles/[id] -> one article (any status).
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireModuleApi("docs", "read");
  if (denied) return denied;
  const { id } = await params;
  const tenant = resolveTenantId(req);
  try {
    const rows = await withPg(async (c) => {
      const { rows } = await c.query(
        `SELECT a.*,
                s.number AS section_number, s.title AS section_title, s.slug AS section_slug,
                d.slug AS domain_slug, d.title AS domain_title
           FROM public.doc_articles a
           LEFT JOIN public.doc_sections s ON s.id = a.section_id AND s.tenant_id = a.tenant_id
           LEFT JOIN public.doc_domains d ON d.id = s.domain_id AND d.tenant_id = a.tenant_id
          WHERE a.tenant_id = $1 AND a.id = $2::uuid`,
        [tenant, id],
      );
      return rows;
    });
    if (!rows) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if (!rows.length) return NextResponse.json({ error: "Not found." }, { status: 404 });
    return NextResponse.json({ article: rows[0] });
  } catch (e) {
    if (isMissingTable(e))
      return NextResponse.json({ error: DOCS_SCHEMA_MSG, missing: true }, { status: 503 });
    return NextResponse.json({ error: "Could not load the article." }, { status: 500 });
  }
}

// PATCH /api/admin/docs/articles/[id] -> update draft fields.
// Status transitions go through /api/admin/docs/publish (draft->published)
// and /api/admin/docs/restore (any->draft from a version) — never here.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireModuleApi("docs", "write");
  if (denied) return denied;
  const { id } = await params;
  const tenant = resolveTenantId(req);
  const b = await req.json().catch(() => ({}));

  const sets: string[] = [];
  const vals: any[] = [tenant, id];
  const push = (col: string, val: any) => {
    vals.push(val);
    sets.push(`${col} = $${vals.length}`);
  };

  for (const key of EDITABLE) {
    if (!(key in b)) continue;
    const v = b[key];
    if (key === "slug") {
      const s = slugify(String(v || ""));
      if (!s) return NextResponse.json({ error: "Slug is required." }, { status: 400 });
      push("slug", s);
    } else if (key === "title") {
      const t = String(v || "").trim();
      if (!t) return NextResponse.json({ error: "Title is required." }, { status: 400 });
      push("title", t);
    } else if (key === "content_type") {
      push("content_type", v === "tooltip" ? "tooltip" : "article");
    } else if (key === "section_id") {
      push("section_id", v ? String(v) : null);
    } else if (key === "sort") {
      push("sort", Number.isFinite(+v) ? +v : 0);
    } else if (key === "number" || key === "keywords" || key === "portal_link") {
      push(key, String(v || "").trim() || null);
    } else if (key === "audience_slug") {
      push(key, String(v || "").trim() || "buyer");
    } else {
      push(key, v ?? null);
    }
  }
  if (!sets.length) return NextResponse.json({ error: "Nothing to update." }, { status: 400 });

  try {
    const out = await withPg(async (c) => {
      const { rows } = await c.query(
        `UPDATE public.doc_articles SET ${sets.join(", ")}, updated_at = now()
          WHERE tenant_id = $1 AND id = $2::uuid
          RETURNING *`,
        vals,
      );
      return rows[0];
    });
    if (out === null) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if (!out) return NextResponse.json({ error: "Not found." }, { status: 404 });
    return NextResponse.json({ article: out });
  } catch (e: any) {
    if (isMissingTable(e))
      return NextResponse.json({ error: DOCS_SCHEMA_MSG, missing: true }, { status: 503 });
    if (e?.code === "23505")
      return NextResponse.json({ error: "That slug is already taken for this tenant." }, { status: 409 });
    return NextResponse.json({ error: "Could not update the article." }, { status: 500 });
  }
}
