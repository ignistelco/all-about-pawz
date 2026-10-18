import { NextRequest, NextResponse } from "next/server";
import { requireModuleApi } from "@/lib/admin/modules";
import { ADMIN_TENANT_ID } from "@/lib/admin-api";
import { resolveActiveTenantId } from "@/lib/admin/tenant-resolution";
import { platformAudit, withPg } from "@/lib/crm/enterprise";
import {
  TEMPLATE_HOME_SLUG,
  isTemplateKey,
  normalizeTemplateBlocks,
  normalizeTemplatePages,
  type TemplatePage,
} from "@/lib/site-templates";
import { invalidateCustomTemplateCache } from "@/lib/site-templates-db";

/* /api/admin/website/templates/custom — the Template Builder API
 * (Franchise Management Portal, owner spec 2026-10-17).
 *
 * Templates stop being code-only: the admin authors templates here —
 * a name, a description, and an ordered list of content blocks from
 * the site section vocabulary (src/lib/site-templates.ts) — stored in
 * public.site_templates (migration 20261143). A template renders on a
 * tenant's site only while PUBLISHED; drafts are the workbench.
 * Assignments (here and in My Website) accept published custom keys
 * alongside the code registry via isKnownTemplateKey.
 *
 * Creating/editing templates is a MASTER prerogative, enforced like
 * template assignment: the caller's session-resolved active tenant
 * must be the master tenant. A template's KEY is immutable once
 * created (tenants reference it); rename the display name instead.
 * Deleting a template never breaks a tenant: resolution falls back to
 * the house template for a missing key.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function slugifyKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

async function masterGate(req: NextRequest, client: any): Promise<NextResponse | null> {
  const callerTenant = await resolveActiveTenantId(client, req);
  if (callerTenant !== ADMIN_TENANT_ID()) {
    return NextResponse.json(
      { error: "The Template Builder is a master-tenant surface." },
      { status: 403 },
    );
  }
  return null;
}

async function audit(client: any, action: string, id: string, metadata: any) {
  try {
    await platformAudit(client, {
      action,
      targetType: "site_template",
      targetId: id,
      actorRole: "admin",
      metadata,
    });
  } catch {
    /* audit is best-effort */
  }
}

/** The legacy `blocks` column mirrors a multi-page template's home
 *  page (or its first page) so single-composition readers — summaries,
 *  pre-20261145 fallbacks — always see a sensible composition. */
function mirrorBlocks(pages: TemplatePage[]) {
  const home = pages.find((p) => p.slug === TEMPLATE_HOME_SLUG) ?? pages[0];
  return home ? home.blocks : [];
}

export async function GET() {
  const gate = await requireModuleApi("administration", "read");
  if (gate) return gate;
  const out = await withPg(async (client) => {
    const cols = `id::text AS id, key, name, description, blocks, status, created_by, created_at, updated_at`;
    try {
      const r = await client.query(
        `SELECT ${cols}, pages FROM public.site_templates ORDER BY created_at ASC`,
      );
      return NextResponse.json({ data: r.rows });
    } catch {
      // Pre-20261145 database: no pages column yet.
      const r = await client.query(
        `SELECT ${cols} FROM public.site_templates ORDER BY created_at ASC`,
      );
      return NextResponse.json({ data: r.rows });
    }
  });
  return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 503 });
}

export async function POST(req: NextRequest) {
  const gate = await requireModuleApi("administration", "write");
  if (gate) return gate;
  let body: any = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const name = String(body?.name || "").trim();
  if (!name) return NextResponse.json({ error: "A template needs a name" }, { status: 400 });
  // Multi-page authoring (20261145): a template is created either from a
  // pages array (the current builder) or a bare blocks list (the legacy
  // single composition). Pages win when both arrive; `blocks` is then
  // mirrored from the home page.
  let pages: TemplatePage[] | null = null;
  if (body?.pages !== undefined && body?.pages !== null) {
    pages = normalizeTemplatePages(body.pages);
    if (!pages) {
      return NextResponse.json(
        { error: "pages must be 1–12 pages, each with a unique unreserved slug, a title, and known block types" },
        { status: 400 },
      );
    }
  }
  const blocks = pages ? mirrorBlocks(pages) : normalizeTemplateBlocks(body?.blocks ?? []);
  if (!blocks) return NextResponse.json({ error: "blocks must be an array of known block types" }, { status: 400 });
  const status = body?.status === "published" ? "published" : "draft";

  const out = await withPg(async (client) => {
    const denied = await masterGate(req, client);
    if (denied) return denied;

    // Key: slugified name, never colliding with the code registry or
    // an existing custom template.
    let base = slugifyKey(name) || "template";
    if (isTemplateKey(base)) base = `${base}-custom`;
    let key = base;
    for (let n = 2; ; n++) {
      const clash = await client.query(`SELECT 1 FROM public.site_templates WHERE key = $1 LIMIT 1`, [key]);
      if (!clash.rowCount) break;
      key = `${base}-${n}`;
    }

    const ins = await client.query(
      `INSERT INTO public.site_templates (key, name, description, blocks, pages, status, created_by)
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7)
       RETURNING id::text AS id, key, name, description, blocks, pages, status, created_at, updated_at`,
      [key, name, body?.description ? String(body.description).slice(0, 1000) : null, JSON.stringify(blocks), pages ? JSON.stringify(pages) : null, status, "admin"],
    );
    invalidateCustomTemplateCache();
    await audit(client, "website.template_created", ins.rows[0].id, { key, status, pages: pages?.length ?? 0 });
    return NextResponse.json({ data: ins.rows[0] }, { status: 201 });
  });
  return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 503 });
}

export async function PATCH(req: NextRequest) {
  const gate = await requireModuleApi("administration", "write");
  if (gate) return gate;
  let body: any = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const id = String(body?.id || "").trim();
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "id must be a template UUID" }, { status: 400 });

  const sets: string[] = [];
  const vals: any[] = [];
  if (typeof body?.name === "string" && body.name.trim()) {
    vals.push(body.name.trim());
    sets.push(`name = $${vals.length}`);
  }
  if (body?.description !== undefined) {
    vals.push(body.description === null ? null : String(body.description).slice(0, 1000));
    sets.push(`description = $${vals.length}`);
  }
  if (body?.pages !== undefined && body?.pages !== null) {
    const pages = normalizeTemplatePages(body.pages);
    if (!pages) {
      return NextResponse.json(
        { error: "pages must be 1–12 pages, each with a unique unreserved slug, a title, and known block types" },
        { status: 400 },
      );
    }
    vals.push(JSON.stringify(pages));
    sets.push(`pages = $${vals.length}::jsonb`);
    // Keep the legacy blocks mirror in step with the home page.
    vals.push(JSON.stringify(mirrorBlocks(pages)));
    sets.push(`blocks = $${vals.length}::jsonb`);
  } else if (body?.blocks !== undefined) {
    const blocks = normalizeTemplateBlocks(body.blocks);
    if (!blocks) return NextResponse.json({ error: "blocks must be an array of known block types" }, { status: 400 });
    vals.push(JSON.stringify(blocks));
    sets.push(`blocks = $${vals.length}::jsonb`);
  }
  if (body?.status !== undefined) {
    if (body.status !== "draft" && body.status !== "published") {
      return NextResponse.json({ error: "status must be 'draft' or 'published'" }, { status: 400 });
    }
    vals.push(body.status);
    sets.push(`status = $${vals.length}`);
  }
  if (sets.length === 0) return NextResponse.json({ error: "Nothing to update" }, { status: 400 });

  const out = await withPg(async (client) => {
    const denied = await masterGate(req, client);
    if (denied) return denied;
    vals.push(id);
    const upd = await client.query(
      `UPDATE public.site_templates SET ${sets.join(", ")}, updated_at = now()
        WHERE id = $${vals.length}::uuid
        RETURNING id::text AS id, key, name, description, blocks, pages, status, created_at, updated_at`,
      vals,
    );
    if (!upd.rowCount) return NextResponse.json({ error: "Template not found" }, { status: 404 });
    invalidateCustomTemplateCache();
    await audit(client, "website.template_updated", id, { fields: sets.map((s) => s.split(" ")[0]) });
    return NextResponse.json({ data: upd.rows[0] });
  });
  return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 503 });
}

export async function DELETE(req: NextRequest) {
  const gate = await requireModuleApi("administration", "write");
  if (gate) return gate;
  let body: any = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const id = String(body?.id || "").trim();
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "id must be a template UUID" }, { status: 400 });

  const out = await withPg(async (client) => {
    const denied = await masterGate(req, client);
    if (denied) return denied;
    const del = await client.query(
      `DELETE FROM public.site_templates WHERE id = $1::uuid RETURNING key`,
      [id],
    );
    if (!del.rowCount) return NextResponse.json({ error: "Template not found" }, { status: 404 });
    invalidateCustomTemplateCache();
    await audit(client, "website.template_deleted", id, { key: del.rows[0].key });
    return NextResponse.json({ success: true });
  });
  return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 503 });
}
