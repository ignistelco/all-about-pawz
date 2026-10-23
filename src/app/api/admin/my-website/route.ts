// ---------------------------------------------------------------------------
// /api/admin/my-website — S6 franchise "My Website" API
// (franchise authoring spec, ~/workspace/your_files/aapawz-docs/
// franchise-authoring-spec.md, step S6).
//
// SESSION-TENANT SCOPED. Every read and write binds the tenant resolved
// from the caller's session (resolveActiveTenantId — membership/role
// derived, identity-bound switcher selection honored), NEVER a tenant id
// from the request: a body/query naming any tenant id is refused. A
// franchise owner therefore edits exactly their own site; the master
// admin editing here edits the master site.
//
// GET   -> the session tenant's brand columns, its template_key, its own
//          cms_global_content settings (key→value map), and its own
//          cms_banners / cms_galleries / cms_navigation rows.
// PATCH -> sectioned updates { brand?, settings?, templateKey?,
//          banners?, galleries?, navigation? }:
//            brand       — ONLY the session tenant's tenants row
//                          (whitelisted brand columns).
//            settings    — upserts ONLY the session tenant's
//                          cms_global_content rows (repo.saveSettings'
//                          row shape: tenant_id, locale 'en-US',
//                          content_key, label, value_text, content_group).
//            templateKey — validated against the master-approved
//                          registry (isTemplateKey); franchisees choose
//                          only among registered templates.
//            banners / galleries / navigation — tenant-bound CRUD over
//                          the session tenant's own CMS rows.
//
// WHY banners/galleries/navigation writes live HERE and not in
// /api/admin/cms/actions: that route binds every write with
// resolveTenantId(req) from src/lib/admin-api.ts (import at
// src/app/api/admin/cms/actions/route.ts:16; used for the banner insert
// at :202, navigation at :279/:292, global content at :333), and
// resolveTenantId is the SYNC cookie path — decodeBoundSelectionFromCookies
// or, when there is no identity-bound selection, ADMIN_TENANT_ID(), the
// MASTER tenant. A franchise session without a stored selection would
// silently write the master tenant's rows. That is master-bound for the
// common case, so this surface implements its own session-bound writes.
// ---------------------------------------------------------------------------

import { NextRequest, NextResponse } from "next/server";
import { requireModuleApi } from "@/lib/admin/modules";
import { resolveActiveTenantId } from "@/lib/admin/tenant-resolution";
import { platformAudit, withPg } from "@/lib/crm/enterprise";
import { SITE_TEMPLATES } from "@/lib/site-templates";
import { isKnownTemplateKey, loadTemplateLibrary } from "@/lib/site-templates-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The tenant brand columns (spec §1.6) — the only tenants columns this
// surface may write.
const BRAND_COLUMNS = [
  "logo_url",
  "logo_dark_url",
  "favicon_url",
  "primary_color",
  "secondary_color",
  "accent_color",
  "brand_font",
  "support_email",
  "support_phone",
  "website_url",
  "custom_domain",
  "primary_domain",
] as const;

const BANNER_TYPES = new Set(["hero", "promo_bar", "popup", "inline", "footer", "alert"]);
const BANNER_PLACEMENTS = new Set(["home", "all_pages", "services", "booking", "portal", "custom"]);
const GALLERY_TYPES = new Set(["before_after", "portfolio", "facility", "team", "general"]);
const MENU_KEYS = new Set(["primary", "footer", "mobile", "utility", "portal"]);
const NAV_VISIBILITY = new Set(["public", "authenticated", "staff_only", "hidden"]);

// Copied from src/lib/repo.ts (contentGroupFor / prettifyKey — not exported
// there): the cms_global_content group a settings key belongs to.
function contentGroupFor(key: string): string {
  if (["phone", "email", "addressLine1", "addressLine2", "address", "city", "state", "postalCode"].includes(key)) return "contact";
  if (["facebook", "instagram", "twitter", "youtube", "tiktok"].includes(key)) return "social";
  if (/^hours/i.test(key)) return "hours";
  if (/^footer/i.test(key)) return "footer";
  return "general";
}
function prettifyKey(key: string): string {
  return key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
}

async function templateKeyColumnExists(client: any): Promise<boolean> {
  const r = await client.query(
    `SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'tenants' AND column_name = 'template_key'
      LIMIT 1`,
  );
  return r.rowCount > 0;
}

/** tenants.website_mode (migration 20261143) — same pre-migration
 *  tolerance as template_key. */
async function websiteModeColumnExists(client: any): Promise<boolean> {
  const r = await client.query(
    `SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'tenants' AND column_name = 'website_mode'
      LIMIT 1`,
  );
  return r.rowCount > 0;
}

async function audit(client: any, action: string, targetId: string | null, metadata: Record<string, any>) {
  try {
    await platformAudit(client, { action, targetType: "tenant_website", targetId, actorRole: "admin", metadata });
  } catch {
    /* audit is best-effort — platformAudit exists (lib/crm/enterprise) */
  }
}

function str(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === "" ? null : s;
}

export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("administration", "write");
  if (gate) return gate;

  const data = await withPg(async (client) => {
    const tenantId = await resolveActiveTenantId(client, req);
    const hasKey = await templateKeyColumnExists(client);
    const hasMode = await websiteModeColumnExists(client);

    const brandRes = await client.query(
      `SELECT id::text AS id, name, slug, tenant_type,
              logo_url, logo_dark_url, favicon_url, primary_color, secondary_color,
              accent_color, brand_font, support_email, support_phone, website_url,
              custom_domain, primary_domain, social_links
              ${hasKey ? ", template_key" : ", NULL::text AS template_key"}
              ${hasMode ? ", website_mode" : ", NULL::text AS website_mode"}
         FROM public.tenants WHERE id = $1::uuid LIMIT 1`,
      [tenantId],
    );
    const t = brandRes.rows[0];
    if (!t) return null;

    const settingsRes = await client.query(
      `SELECT content_key, value_text FROM public.cms_global_content
        WHERE tenant_id = $1 AND locale = 'en-US' ORDER BY content_key`,
      [tenantId],
    );
    const settings: Record<string, string> = {};
    for (const r of settingsRes.rows) settings[r.content_key] = r.value_text ?? "";

    const banners = await client.query(
      `SELECT id::text AS id, name, banner_type, headline, subheadline, body,
              image_url, cta_label, cta_url, placement, sort_order, is_active,
              starts_at, ends_at, dismissible
         FROM public.cms_banners WHERE tenant_id = $1
        ORDER BY sort_order ASC, created_at ASC`,
      [tenantId],
    );
    const galleries = await client.query(
      `SELECT g.id::text AS id, g.name, g.slug, g.description, g.gallery_type,
              g.is_published, g.sort_order,
              (SELECT COUNT(*)::int FROM public.cms_gallery_items i WHERE i.gallery_id = g.id) AS item_count
         FROM public.cms_galleries g WHERE g.tenant_id = $1
        ORDER BY g.sort_order ASC, g.created_at ASC`,
      [tenantId],
    );
    const navigation = await client.query(
      `SELECT id::text AS id, menu_key, label, url, page_id::text AS page_id,
              parent_id::text AS parent_id, sort_order, opens_new_tab, icon,
              visibility, is_active
         FROM public.cms_navigation WHERE tenant_id = $1
        ORDER BY menu_key ASC, sort_order ASC, created_at ASC`,
      [tenantId],
    );

    return {
      tenant: { id: String(t.id), name: t.name, slug: t.slug, tenant_type: t.tenant_type ?? null },
      brand: {
        logo_url: t.logo_url ?? null,
        logo_dark_url: t.logo_dark_url ?? null,
        favicon_url: t.favicon_url ?? null,
        primary_color: t.primary_color ?? null,
        secondary_color: t.secondary_color ?? null,
        accent_color: t.accent_color ?? null,
        brand_font: t.brand_font ?? null,
        support_email: t.support_email ?? null,
        support_phone: t.support_phone ?? null,
        website_url: t.website_url ?? null,
        custom_domain: t.custom_domain ?? null,
        primary_domain: t.primary_domain ?? null,
        social_links:
          t.social_links && typeof t.social_links === "object" && !Array.isArray(t.social_links)
            ? t.social_links
            : {},
      },
      templateKey: t.template_key ?? null,
      websiteMode: t.website_mode ?? "template",
      templates: await loadTemplateLibrary(),
      settings,
      banners: banners.rows,
      galleries: galleries.rows,
      navigation: navigation.rows,
    };
  });

  if (!data) {
    return NextResponse.json(
      { error: "Database unavailable or session tenant not found — My Website could not be loaded." },
      { status: 503 },
    );
  }
  return NextResponse.json(data);
}

// --- Tenant-bound CMS row CRUD (banners / galleries / navigation) --------
// Every statement filters tenant_id = the SESSION tenant, so an id naming
// another tenant's row matches nothing and the write is a no-op 404.

type CrudResult = { status: number; payload: Record<string, any> };

async function bannerCrud(client: any, tenantId: string, op: any): Promise<CrudResult> {
  const action = String(op?.action || "");
  if (action === "delete") {
    const id = String(op?.id || "");
    if (!UUID_RE.test(id)) return { status: 400, payload: { error: "banners.id must be a UUID" } };
    const n = (await client.query(`DELETE FROM public.cms_banners WHERE id = $1::uuid AND tenant_id = $2`, [id, tenantId])).rowCount;
    return n
      ? { status: 200, payload: { ok: true, deleted: id } }
      : { status: 404, payload: { error: "Banner not found for this tenant" } };
  }
  const row = op?.row && typeof op.row === "object" ? op.row : {};
  const name = str(row.name);
  const bannerType = BANNER_TYPES.has(String(row.banner_type)) ? String(row.banner_type) : "promo_bar";
  const placement = BANNER_PLACEMENTS.has(String(row.placement)) ? String(row.placement) : "home";
  if (action === "create") {
    if (!name) return { status: 400, payload: { error: "banners.row.name is required" } };
    const ins = await client.query(
      `INSERT INTO public.cms_banners
         (id, tenant_id, name, banner_type, headline, subheadline, body, image_url,
          cta_label, cta_url, placement, sort_order, is_active, starts_at, ends_at,
          dismissible, metadata, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
               $13::timestamptz, $14::timestamptz, $15, '{}'::jsonb, now(), now())
       RETURNING id::text AS id`,
      [tenantId, name, bannerType, str(row.headline), str(row.subheadline), str(row.body),
       str(row.image_url), str(row.cta_label), str(row.cta_url), placement,
       Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : 0,
       row.is_active !== undefined ? Boolean(row.is_active) : true,
       str(row.starts_at), str(row.ends_at),
       row.dismissible !== undefined ? Boolean(row.dismissible) : false],
    );
    return { status: 201, payload: { ok: true, id: ins.rows[0].id } };
  }
  if (action === "update") {
    const id = String(op?.id || row.id || "");
    if (!UUID_RE.test(id)) return { status: 400, payload: { error: "banners.id must be a UUID" } };
    const n = (await client.query(
      `UPDATE public.cms_banners
          SET name = COALESCE($1, name), banner_type = $2,
              headline = $3, subheadline = $4, body = $5, image_url = $6,
              cta_label = $7, cta_url = $8, placement = $9,
              sort_order = COALESCE($10, sort_order), is_active = COALESCE($11, is_active),
              starts_at = $12::timestamptz, ends_at = $13::timestamptz,
              dismissible = COALESCE($14, dismissible), updated_at = now()
        WHERE id = $15::uuid AND tenant_id = $16`,
      [name, bannerType, str(row.headline), str(row.subheadline), str(row.body),
       str(row.image_url), str(row.cta_label), str(row.cta_url), placement,
       row.sort_order !== undefined && Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : null,
       row.is_active !== undefined ? Boolean(row.is_active) : null,
       str(row.starts_at), str(row.ends_at),
       row.dismissible !== undefined ? Boolean(row.dismissible) : null,
       id, tenantId],
    )).rowCount;
    return n
      ? { status: 200, payload: { ok: true, id } }
      : { status: 404, payload: { error: "Banner not found for this tenant" } };
  }
  return { status: 400, payload: { error: "banners.action must be create, update, or delete" } };
}

async function galleryCrud(client: any, tenantId: string, op: any): Promise<CrudResult> {
  const action = String(op?.action || "");
  if (action === "delete") {
    const id = String(op?.id || "");
    if (!UUID_RE.test(id)) return { status: 400, payload: { error: "galleries.id must be a UUID" } };
    const n = (await client.query(`DELETE FROM public.cms_galleries WHERE id = $1::uuid AND tenant_id = $2`, [id, tenantId])).rowCount;
    return n
      ? { status: 200, payload: { ok: true, deleted: id } }
      : { status: 404, payload: { error: "Gallery not found for this tenant" } };
  }
  const row = op?.row && typeof op.row === "object" ? op.row : {};
  const name = str(row.name);
  const galleryType = GALLERY_TYPES.has(String(row.gallery_type)) ? String(row.gallery_type) : "general";
  if (action === "create") {
    if (!name) return { status: 400, payload: { error: "galleries.row.name is required" } };
    const slug =
      str(row.slug) || name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "gallery";
    const ins = await client.query(
      `INSERT INTO public.cms_galleries
         (id, tenant_id, name, slug, description, gallery_type, is_published,
          sort_order, metadata, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, '{}'::jsonb, now(), now())
       RETURNING id::text AS id`,
      [tenantId, name, slug, str(row.description), galleryType,
       row.is_published !== undefined ? Boolean(row.is_published) : false,
       Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : 0],
    );
    return { status: 201, payload: { ok: true, id: ins.rows[0].id } };
  }
  if (action === "update") {
    const id = String(op?.id || row.id || "");
    if (!UUID_RE.test(id)) return { status: 400, payload: { error: "galleries.id must be a UUID" } };
    const n = (await client.query(
      `UPDATE public.cms_galleries
          SET name = COALESCE($1, name), slug = COALESCE($2, slug),
              description = $3, gallery_type = $4, is_published = COALESCE($5, is_published),
              sort_order = COALESCE($6, sort_order), updated_at = now()
        WHERE id = $7::uuid AND tenant_id = $8`,
      [name, str(row.slug), str(row.description), galleryType,
       row.is_published !== undefined ? Boolean(row.is_published) : null,
       row.sort_order !== undefined && Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : null,
       id, tenantId],
    )).rowCount;
    return n
      ? { status: 200, payload: { ok: true, id } }
      : { status: 404, payload: { error: "Gallery not found for this tenant" } };
  }
  return { status: 400, payload: { error: "galleries.action must be create, update, or delete" } };
}

async function navigationCrud(client: any, tenantId: string, op: any): Promise<CrudResult> {
  const action = String(op?.action || "");
  if (action === "delete") {
    const id = String(op?.id || "");
    if (!UUID_RE.test(id)) return { status: 400, payload: { error: "navigation.id must be a UUID" } };
    const n = (await client.query(`DELETE FROM public.cms_navigation WHERE id = $1::uuid AND tenant_id = $2`, [id, tenantId])).rowCount;
    return n
      ? { status: 200, payload: { ok: true, deleted: id } }
      : { status: 404, payload: { error: "Navigation row not found for this tenant" } };
  }
  const row = op?.row && typeof op.row === "object" ? op.row : {};
  const label = str(row.label);
  const menuKey = MENU_KEYS.has(String(row.menu_key)) ? String(row.menu_key) : "primary";
  const visibility = NAV_VISIBILITY.has(String(row.visibility)) ? String(row.visibility) : "public";
  const url = str(row.url);
  const pageId = row.page_id && UUID_RE.test(String(row.page_id)) ? String(row.page_id) : null;
  const parentId = row.parent_id && UUID_RE.test(String(row.parent_id)) ? String(row.parent_id) : null;
  if (action === "create") {
    if (!label) return { status: 400, payload: { error: "navigation.row.label is required" } };
    if (!url && !pageId) {
      return { status: 400, payload: { error: "navigation requires a url or a page_id (table CHECK constraint)" } };
    }
    const ins = await client.query(
      `INSERT INTO public.cms_navigation
         (id, tenant_id, menu_key, label, url, page_id, parent_id, sort_order,
          opens_new_tab, icon, visibility, is_active, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $5::uuid, $6::uuid, $7, $8, $9, $10, $11, now(), now())
       RETURNING id::text AS id`,
      [tenantId, menuKey, label, url, pageId, parentId,
       Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : 0,
       Boolean(row.opens_new_tab), str(row.icon), visibility,
       row.is_active !== undefined ? Boolean(row.is_active) : true],
    );
    return { status: 201, payload: { ok: true, id: ins.rows[0].id } };
  }
  if (action === "update") {
    const id = String(op?.id || row.id || "");
    if (!UUID_RE.test(id)) return { status: 400, payload: { error: "navigation.id must be a UUID" } };
    const n = (await client.query(
      `UPDATE public.cms_navigation
          SET menu_key = $1, label = COALESCE($2, label), url = $3,
              page_id = $4::uuid, parent_id = $5::uuid, sort_order = COALESCE($6, sort_order),
              opens_new_tab = COALESCE($7, opens_new_tab), icon = $8, visibility = $9,
              is_active = COALESCE($10, is_active),
              updated_at = now()
        WHERE id = $11::uuid AND tenant_id = $12`,
      [menuKey, label, url, pageId, parentId,
       row.sort_order !== undefined && Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : null,
       row.opens_new_tab !== undefined ? Boolean(row.opens_new_tab) : null, str(row.icon), visibility,
       row.is_active !== undefined ? Boolean(row.is_active) : null,
       id, tenantId],
    )).rowCount;
    return n
      ? { status: 200, payload: { ok: true, id } }
      : { status: 404, payload: { error: "Navigation row not found for this tenant" } };
  }
  return { status: 400, payload: { error: "navigation.action must be create, update, or delete" } };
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

  // Tenant binding is session-only: a request naming a tenant is refused,
  // never honored.
  if (body && (body.tenantId !== undefined || body.tenant_id !== undefined)) {
    return NextResponse.json(
      { error: "Tenant binding comes from your session — do not send a tenant id." },
      { status: 400 },
    );
  }

  if (body?.templateKey !== undefined && !(await isKnownTemplateKey(body.templateKey))) {
    return NextResponse.json(
      { error: `templateKey must be one of the registered templates: ${SITE_TEMPLATES.map((t) => t.key).join(", ")}, or a published custom template` },
      { status: 400 },
    );
  }

  const result = await withPg(async (client) => {
    const tenantId = await resolveActiveTenantId(client, req);
    const saved: Record<string, any> = {};

    // --- brand: ONLY the session tenant's tenants row --------------------
    if (body.brand && typeof body.brand === "object") {
      const sets: string[] = [];
      const params: any[] = [];
      for (const col of BRAND_COLUMNS) {
        if (body.brand[col] !== undefined) {
          params.push(str(body.brand[col]));
          sets.push(`${col} = $${params.length}`);
        }
      }
      if (body.brand.social_links !== undefined) {
        const sl = body.brand.social_links;
        if (sl !== null && (typeof sl !== "object" || Array.isArray(sl))) {
          return { status: 400, payload: { error: "brand.social_links must be a JSON object" } };
        }
        // tenants.social_links is NOT NULL with a '{}' default — a null
        // clear writes the empty object, never SQL NULL.
        params.push(sl === null ? "{}" : JSON.stringify(sl));
        sets.push(`social_links = $${params.length}::jsonb`);
      }
      if (sets.length) {
        params.push(tenantId);
        const n = (await client.query(
          `UPDATE public.tenants SET ${sets.join(", ")}, updated_at = now()
            WHERE id = $${params.length}::uuid`,
          params,
        )).rowCount;
        if (!n) return { status: 404, payload: { error: "Session tenant not found" } };
        saved.brand = true;
      }
    }

    // --- settings: ONLY the session tenant's cms_global_content rows ----
    if (body.settings && typeof body.settings === "object") {
      const keys = Object.keys(body.settings);
      for (const key of keys) {
        if (!/^[A-Za-z0-9_.-]{1,120}$/.test(key)) {
          return { status: 400, payload: { error: `Invalid settings key: ${key}` } };
        }
        await client.query(
          `INSERT INTO public.cms_global_content
             (tenant_id, locale, content_key, label, value_text, content_group)
           VALUES ($1, 'en-US', $2, $3, $4, $5)
           ON CONFLICT (tenant_id, content_key, locale)
           DO UPDATE SET label = EXCLUDED.label, value_text = EXCLUDED.value_text,
                         content_group = EXCLUDED.content_group, updated_at = now()`,
          [tenantId, key, prettifyKey(key), body.settings[key] === null ? null : String(body.settings[key]), contentGroupFor(key)],
        );
      }
      saved.settings = keys;
    }

    // --- template: franchisees choose among the master-approved registry -
    if (body.templateKey !== undefined) {
      if (!(await templateKeyColumnExists(client))) {
        return {
          status: 503,
          payload: { error: "tenants.template_key does not exist yet — migration 20261099 has not been applied." },
        };
      }
      await client.query(
        `UPDATE public.tenants SET template_key = $1, updated_at = now() WHERE id = $2::uuid`,
        [body.templateKey, tenantId],
      );
      saved.templateKey = body.templateKey;
    }

    // --- website mode: how this tenant's website is provided -----------
    // 'template' = a platform template renders their domain; 'wordpress'
    // = their connected WordPress is the website. Switching TO wordpress
    // requires a stored connection (connect first, via
    // /api/admin/my-website/wordpress) — a mode with nothing behind it
    // would strand the tenant's site.
    if (body.websiteMode !== undefined) {
      if (body.websiteMode !== "template" && body.websiteMode !== "wordpress") {
        return { status: 400, payload: { error: "websiteMode must be 'template' or 'wordpress'" } };
      }
      if (!(await websiteModeColumnExists(client))) {
        return {
          status: 503,
          payload: { error: "tenants.website_mode does not exist yet — migration 20261143 has not been applied." },
        };
      }
      if (body.websiteMode === "wordpress") {
        const c = await client.query(
          `SELECT 1 FROM public.tenant_wordpress_connections
            WHERE tenant_id = $1::uuid AND status <> 'disconnected' LIMIT 1`,
          [tenantId],
        ).catch((e: any) => {
          // Store not applied yet (42P01) reads as "not connected"; real failures surface.
          if (e?.code === "42P01") return { rowCount: 0 };
          throw e;
        });
        if (!c.rowCount) {
          return {
            status: 400,
            payload: { error: "Connect your WordPress first — then your site can run on it." },
          };
        }
      }
      await client.query(
        `UPDATE public.tenants SET website_mode = $1, updated_at = now() WHERE id = $2::uuid`,
        [body.websiteMode, tenantId],
      );
      saved.websiteMode = body.websiteMode;
    }

    // --- own CMS rows: tenant-bound CRUD ---------------------------------
    if (body.banners !== undefined) {
      const r = await bannerCrud(client, tenantId, body.banners);
      if (r.status >= 400) return { status: r.status, payload: r.payload };
      saved.banners = r.payload;
    }
    if (body.galleries !== undefined) {
      const r = await galleryCrud(client, tenantId, body.galleries);
      if (r.status >= 400) return { status: r.status, payload: r.payload };
      saved.galleries = r.payload;
    }
    if (body.navigation !== undefined) {
      const r = await navigationCrud(client, tenantId, body.navigation);
      if (r.status >= 400) return { status: r.status, payload: r.payload };
      saved.navigation = r.payload;
    }

    if (Object.keys(saved).length) {
      await audit(client, "website.my_website_updated", tenantId, { sections: Object.keys(saved) });
    }
    return { status: 200, payload: { ok: true, tenantId, saved } };
  });

  if (!result) {
    return NextResponse.json({ error: "Database unavailable — changes were not saved." }, { status: 503 });
  }
  return NextResponse.json(result.payload, { status: result.status });
}
