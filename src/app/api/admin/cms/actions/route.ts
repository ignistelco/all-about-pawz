// ---------------------------------------------------------------------------
// /api/admin/cms/actions/route.ts
//
// CMS & Website Operations — 10 handlers for the CMS module (Section 9 of
// the tree). Each handler writes to (or reads from) the live CMS tables:
//   cms_pages, cms_page_revisions, cms_banners, cms_galleries,
//   cms_gallery_items, cms_navigation, cms_global_content, cms_seo.
// Plus crm_surcharges (pricing rules), crm_services (catalog), and
// commerce_payment_methods (gateway settings).
//
// All invocations are audit-logged via the shared auditAction() helper.
// ---------------------------------------------------------------------------

import { NextRequest, NextResponse } from "next/server";
import { guardPayloadIds, guardRequiredFields } from "@/lib/quick-actions/validate";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { pgExec, pgQuery } from "@/lib/pg";
import { withPg } from "@/lib/crm/enterprise";
import { upsertDocPolicy } from "@/lib/policies/site-policies";
import { auditAction, getActorIdFromRequest } from "@/lib/quick-actions/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Policy pages on the public site are served from the Document Center doc
// store (doc_articles, content_type='policy') via repo.list("policies")
// (policy-boxes island + /policies/[slug], slug = slugified title). The
// legal-waivers and policies-page quick actions write there — through the
// single-store writer in lib/policies/site-policies.ts — so an edit in the
// admin is what the site renders. (S1 consolidation: public.policies is
// retired as a write target; they used to write cms_pages before that,
// which has no public renderer.)
async function upsertPolicy(tenant: string, title: string, body: string | null): Promise<{ id: string; slug: string; created: boolean }> {
  const out = await withPg(async (c) => upsertDocPolicy(c, tenant, title, body));
  if (!out) throw new Error("Database unavailable");
  return { id: out.policy.id, slug: out.policy.slug, created: out.created };
}

export async function POST(req: NextRequest) {
  const gate = await requireModuleApi("administration", "write");
  if (gate) return gate;

  let action = "";
  let payload: Record<string, unknown> = {};
  let actorId: string | null = null;
  let ip: string | null = null;

  try {
    const body = await req.json();
    action = String(body.action || "");
    payload = body.payload ?? body;
    delete (payload as Record<string, unknown>).action;
    const idGuard = guardPayloadIds(payload);
    if (idGuard) return idGuard;
    const reqGuard = guardRequiredFields(action, payload);
    if (reqGuard) return reqGuard;
    actorId = await getActorIdFromRequest(req);
    ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  } catch (e) {
    return NextResponse.json({ error: `Invalid request body: ${e instanceof Error ? e.message : "unknown"}` }, { status: 400 });
  }

  const shortAction = action.replace(/^[a-z]+_/, "");

  try {
    switch (shortAction) {
      // ───────────────────────────────────────────────────────────────────
      // PRICING RULES
      // ───────────────────────────────────────────────────────────────────

      case "edit_pricing_rules":
      case "pricing_rules": {
        // cms_edit_pricing_rules → edit_pricing_rules
        // Batch update surcharge rules: enable/disable, adjust amounts,
        // toggle auto-apply. Accepts an array of rule updates.
        const rules = (payload.rules as Array<{
          surcharge_id?: string; amount?: number; percent?: number;
          auto_apply?: boolean; is_active?: boolean;
        }>) || [];
        let updated = 0;
        for (const r of rules) {
          if (!r.surcharge_id) continue;
          updated += await pgExec(
            `UPDATE public.crm_surcharges
                SET amount = COALESCE($1, amount),
                    percent = COALESCE($2, percent),
                    auto_apply = COALESCE($3, auto_apply),
                    is_active = COALESCE($4, is_active),
                    updated_at = now()
              WHERE id = $5::uuid AND tenant_id = $6`,
            [r.amount !== undefined ? r.amount : null, r.percent !== undefined ? r.percent : null,
             r.auto_apply !== undefined ? r.auto_apply : null,
             r.is_active !== undefined ? r.is_active : null,
             r.surcharge_id, resolveTenantId(req)],
          );
        }
        await auditAction({ action, domain: "crm", tableName: "crm_surcharges", recordId: null, afterData: { rulesUpdated: updated, totalRules: rules.length }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, rulesUpdated: updated, totalRules: rules.length, message: `${updated} pricing rules updated` });
      }

      // ───────────────────────────────────────────────────────────────────
      // PAGE EDITOR
      // ───────────────────────────────────────────────────────────────────

      case "update_page": {
        // cms_update_page → update_page
        // Update a CMS page's title, body, blocks, excerpt, and featured
        // image. Also creates a page revision for version history.
        const pageId = String(payload.page_id || "");
        const title = payload.title ? String(payload.title) : null;
        const body = payload.body !== undefined ? String(payload.body) : null;
        const blocks = payload.blocks ? JSON.stringify(payload.blocks) : null;
        const excerpt = payload.excerpt ? String(payload.excerpt) : null;
        const featuredImageUrl = payload.featured_image_url ? String(payload.featured_image_url) : null;
        const changeNote = payload.change_note ? String(payload.change_note) : null;
        // Update the page
        const updated = await pgExec(
          `UPDATE public.cms_pages
              SET title = COALESCE($1, title),
                  body = COALESCE($2, body),
                  blocks = COALESCE($3::jsonb, blocks),
                  excerpt = COALESCE($4, excerpt),
                  featured_image_url = COALESCE($5, featured_image_url),
                  updated_at = now()
            WHERE id = $6::uuid AND tenant_id = $7`,
          [title, body, blocks, excerpt, featuredImageUrl, pageId, resolveTenantId(req)],
        );
        if (!updated) {
          return NextResponse.json({ ok: false, error: "Page not found" }, { status: 404 });
        }
        // Insert a revision for version history
        const revRows = await pgQuery<{ id: string; version: number }>(
          `INSERT INTO public.cms_page_revisions
             (id, tenant_id, page_id, version, title, body, blocks, change_note, created_by, created_at, updated_at)
           SELECT gen_random_uuid(), $1, $2::uuid,
                  COALESCE(MAX(version), 0) + 1,
                  COALESCE($3, (SELECT title FROM public.cms_pages WHERE id = $2::uuid)),
                  COALESCE($4, (SELECT body FROM public.cms_pages WHERE id = $2::uuid)),
                  COALESCE($5::jsonb, (SELECT blocks FROM public.cms_pages WHERE id = $2::uuid)),
                  $6, $7::uuid, now(), now()
             FROM public.cms_page_revisions WHERE page_id = $2::uuid
           RETURNING id, version`,
          [resolveTenantId(req), pageId, title, body, blocks, changeNote, actorId],
        );
        const revisionId = revRows[0]?.id ?? null;
        const version = revRows[0]?.version ?? null;
        await auditAction({ action, domain: "crm", tableName: "cms_pages", recordId: pageId, afterData: { title, revisionId, version }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, pageId, revisionId, version, message: "Page updated" });
      }

      // ───────────────────────────────────────────────────────────────────
      // BANNERS
      // ───────────────────────────────────────────────────────────────────

      case "add_banner": {
        // cms_add_banner → add_banner
        // Create a promotional banner with headline, CTA, placement, and
        // scheduling (starts_at/ends_at).
        // CHECK: banner_type IN ('hero','promo_bar','popup','inline','footer','alert')
        // CHECK: placement IN ('home','all_pages','services','booking','portal','custom')
        const VALID_BANNER_TYPES = new Set(["hero", "promo_bar", "popup", "inline", "footer", "alert"]);
        const VALID_PLACEMENTS = new Set(["home", "all_pages", "services", "booking", "portal", "custom"]);
        const name = String(payload.name || "Banner");
        let bannerType = String(payload.banner_type || "promo_bar");
        if (!VALID_BANNER_TYPES.has(bannerType)) bannerType = "promo_bar";
        const headline = payload.headline ? String(payload.headline) : null;
        const subheadline = payload.subheadline ? String(payload.subheadline) : null;
        const body = payload.body ? String(payload.body) : null;
        const imageUrl = payload.image_url ? String(payload.image_url) : null;
        const ctaLabel = payload.cta_label ? String(payload.cta_label) : null;
        const ctaUrl = payload.cta_url ? String(payload.cta_url) : null;
        let placement = String(payload.placement || "home");
        if (!VALID_PLACEMENTS.has(placement)) placement = "home";
        const startsAt = payload.starts_at ? String(payload.starts_at) : null;
        const endsAt = payload.ends_at ? String(payload.ends_at) : null;
        const dismissible = payload.dismissible !== undefined ? Boolean(payload.dismissible) : true;
        const rows = await pgQuery<{ id: string }>(
          `INSERT INTO public.cms_banners
             (id, tenant_id, name, banner_type, headline, subheadline, body,
              image_url, cta_label, cta_url, placement, sort_order, is_active,
              starts_at, ends_at, dismissible, metadata, created_at, updated_at)
           VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
                   0, true, $11, $12, $13, '{}'::jsonb, now(), now())
           RETURNING id`,
          [resolveTenantId(req), name, bannerType, headline, subheadline, body, imageUrl, ctaLabel, ctaUrl, placement, startsAt, endsAt, dismissible],
        );
        const bannerId = rows[0]?.id ?? null;
        if (!bannerId) {
          return NextResponse.json({ ok: false, error: `Banner "${name}" could not be created — the banner was not saved` }, { status: 500 });
        }
        await auditAction({ action, domain: "crm", tableName: "cms_banners", recordId: bannerId, afterData: { name, headline, placement, bannerType }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, bannerId, name, placement, bannerType, message: "Banner created" });
      }

      // ───────────────────────────────────────────────────────────────────
      // GALLERY
      // ───────────────────────────────────────────────────────────────────

      case "update_gallery": {
        // cms_update_gallery → update_gallery
        // Add a photo to the PUBLIC gallery. The site's gallery reads
        // gallery_photos (GalleryGrid island via repo) — this used to write
        // cms_gallery_items, a store with no public reader, so photos added
        // here never appeared on the site.
        const gallerySlug = payload.gallery_slug ? String(payload.gallery_slug) : null;
        const imageUrl = String(payload.image_url || "");
        const caption = payload.caption ? String(payload.caption) : null;
        const altText = payload.alt_text ? String(payload.alt_text) : null;
        if (!imageUrl) {
          return NextResponse.json({ ok: false, error: "image_url is required" }, { status: 400 });
        }
        const tenant = resolveTenantId(req);
        const rows = await pgQuery<{ id: string }>(
          `INSERT INTO public.gallery_photos
             (id, image, alt, category, "order", visible, tenant_id, "createdAt", "updatedAt")
           VALUES (gen_random_uuid()::text, $1, $2, $3,
                   (SELECT COALESCE(MAX("order"), 0) + 1 FROM public.gallery_photos WHERE tenant_id = $4),
                   true, $4, now(), now())
           RETURNING id`,
          [imageUrl, altText || caption || "", gallerySlug || "general", tenant],
        );
        const galleryItemId = rows[0]?.id ?? null;
        if (!galleryItemId) {
          return NextResponse.json({ ok: false, error: "Gallery item could not be added — the item was not saved" }, { status: 500 });
        }
        await auditAction({ action, domain: "crm", tableName: "gallery_photos", recordId: galleryItemId, afterData: { imageUrl, caption, category: gallerySlug }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, galleryItemId, imageUrl, message: "Gallery photo added — it is live on the public gallery" });
      }

      // ───────────────────────────────────────────────────────────────────
      // NAVIGATION
      // ───────────────────────────────────────────────────────────────────

      case "edit_navigation": {
        // cms_edit_navigation → edit_navigation
        // Add or update a navigation link.
        // CHECK: menu_key IN ('primary','footer','mobile','utility','portal')
        // CHECK: (url IS NOT NULL) OR (page_id IS NOT NULL) — at least one required
        const VALID_MENU_KEYS = new Set(["primary", "footer", "mobile", "utility", "portal"]);
        const navId = payload.nav_id ? String(payload.nav_id) : null;
        let menuKey = String(payload.menu_key || "primary");
        if (!VALID_MENU_KEYS.has(menuKey)) menuKey = "primary";
        const label = payload.label ? String(payload.label) : null;
        const url = payload.url ? String(payload.url) : null;
        const pageId = payload.page_id ? String(payload.page_id) : null;
        if (!url && !pageId) {
          return NextResponse.json({ ok: false, error: "Either url or page_id is required (CHECK constraint)" }, { status: 400 });
        }
        const parentId = payload.parent_id ? String(payload.parent_id) : null;
        const sortOrder = payload.sort_order !== undefined ? Number(payload.sort_order) : 0;
        const opensNewTab = Boolean(payload.opens_new_tab ?? false);
        const icon = payload.icon ? String(payload.icon) : null;
        const isActive = payload.is_active !== undefined ? Boolean(payload.is_active) : true;
        if (navId) {
          const updated = await pgExec(
            `UPDATE public.cms_navigation
                SET label = COALESCE($1, label), url = COALESCE($2, url),
                    page_id = COALESCE($3::uuid, page_id), parent_id = $4::uuid,
                    sort_order = COALESCE($5, sort_order), opens_new_tab = $6,
                    icon = COALESCE($7, icon), is_active = $8, updated_at = now()
              WHERE id = $9::uuid AND tenant_id = $10`,
            [label, url, pageId, parentId, sortOrder, opensNewTab, icon, isActive, navId, resolveTenantId(req)],
          );
          await auditAction({ action, domain: "crm", tableName: "cms_navigation", recordId: navId, afterData: { label, url, menuKey, updated }, actorUserId: actorId, ipAddress: ip });
          return NextResponse.json({ ok: true, navId, updated, message: "Navigation link updated" });
        } else {
          const rows = await pgQuery<{ id: string }>(
            `INSERT INTO public.cms_navigation
               (id, tenant_id, menu_key, label, url, page_id, parent_id,
                sort_order, opens_new_tab, icon, visibility, is_active,
                created_at, updated_at)
             VALUES (gen_random_uuid(), $1, $2, $3, $4, $5::uuid, $6::uuid,
                     $7, $8, $9, 'public', $10, now(), now())
             RETURNING id`,
            [resolveTenantId(req), menuKey, label, url, pageId, parentId, sortOrder, opensNewTab, icon, isActive],
          );
          const newNavId = rows[0]?.id ?? null;
          if (!newNavId) {
            return NextResponse.json({ ok: false, error: "Navigation link could not be created — the link was not saved" }, { status: 500 });
          }
          await auditAction({ action, domain: "crm", tableName: "cms_navigation", recordId: newNavId, afterData: { label, url, menuKey }, actorUserId: actorId, ipAddress: ip });
          return NextResponse.json({ ok: true, navId: newNavId, menuKey, label, message: "Navigation link created" });
        }
      }

      // ───────────────────────────────────────────────────────────────────
      // GLOBAL CONTENT
      // ───────────────────────────────────────────────────────────────────

      case "edit_global_content": {
        // cms_edit_global_content → edit_global_content
        // Upsert a global content variable (key-value pair). If the key
        // already exists, update the value; otherwise insert.
        const contentKey = String(payload.content_key || "");
        const label = payload.label ? String(payload.label) : contentKey;
        const valueText = payload.value_text !== undefined ? String(payload.value_text) : null;
        const valueJson = payload.value_json ? JSON.stringify(payload.value_json) : null;
        const contentGroup = String(payload.content_group || "general");
        // Canonical locale is 'en-US' — the settings API and repo.getSettings()
        // read only that locale. (Default was 'en', which no reader saw.)
        const locale = String(payload.locale || "en-US");
        if (!contentKey) {
          return NextResponse.json({ ok: false, error: "content_key is required" }, { status: 400 });
        }
        // Upsert by (tenant_id, content_key, locale)
        const rows = await pgQuery<{ id: string }>(
          `INSERT INTO public.cms_global_content
             (id, tenant_id, content_key, label, value_text, value_json,
              content_group, locale, created_at, updated_at)
           VALUES (gen_random_uuid(), $1, $2, $3, $4, $5::jsonb, $6, $7, now(), now())
           ON CONFLICT (tenant_id, content_key, locale)
           DO UPDATE SET label = EXCLUDED.label, value_text = EXCLUDED.value_text,
                         value_json = EXCLUDED.value_json, content_group = EXCLUDED.content_group,
                         updated_at = now()
           RETURNING id`,
          [resolveTenantId(req), contentKey, label, valueText, valueJson, contentGroup, locale],
        );
        const contentId = rows[0]?.id ?? null;
        if (!contentId) {
          return NextResponse.json({ ok: false, error: `Global content "${contentKey}" could not be saved` }, { status: 500 });
        }
        await auditAction({ action, domain: "crm", tableName: "cms_global_content", recordId: contentId, afterData: { contentKey, label, contentGroup, locale }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, contentId, contentKey, label, message: "Global content updated" });
      }

      // ───────────────────────────────────────────────────────────────────
      // SEO
      // ───────────────────────────────────────────────────────────────────

      case "update_seo": {
        // cms_update_seo → update_seo
        // Upsert SEO metadata for a page (or for a global scope). If
        // page_id is provided, the scope is 'page'; otherwise scope is
        // 'global'. The unique index is on (tenant_id, page_id) — so we
        // can only ON CONFLICT when page_id is provided.
        const pageId = payload.page_id ? String(payload.page_id) : null;
        // CHECK: scope IN ('page','site_default'). When page_id is provided,
        // scope MUST be 'page'. When no page_id, scope MUST be 'site_default'
        // AND page_id must be NULL.
        const scope = pageId ? "page" : "site_default";
        const metaTitle = payload.meta_title ? String(payload.meta_title) : null;
        const metaDescription = payload.meta_description ? String(payload.meta_description) : null;
        const canonicalUrl = payload.canonical_url ? String(payload.canonical_url) : null;
        const ogTitle = payload.og_title ? String(payload.og_title) : null;
        const ogDescription = payload.og_description ? String(payload.og_description) : null;
        const ogImageUrl = payload.og_image_url ? String(payload.og_image_url) : null;
        const twitterCard = payload.twitter_card ? String(payload.twitter_card) : null;
        // When page_id is provided, use ON CONFLICT (tenant_id, page_id)
        // for upsert. When no page_id (global scope), just INSERT (can't
        // ON CONFLICT on a NULL column).
        let rows;
        if (pageId) {
          rows = await pgQuery<{ id: string }>(
            `INSERT INTO public.cms_seo
               (id, tenant_id, page_id, scope, meta_title, meta_description,
                canonical_url, og_title, og_description, og_image_url,
                twitter_card, created_at, updated_at)
             VALUES (gen_random_uuid(), $1, $2::uuid, $3, $4, $5, $6, $7, $8, $9,
                     $10, now(), now())
             ON CONFLICT (tenant_id, page_id)
             DO UPDATE SET meta_title = EXCLUDED.meta_title,
                           meta_description = EXCLUDED.meta_description,
                           canonical_url = EXCLUDED.canonical_url,
                           og_title = EXCLUDED.og_title,
                           og_description = EXCLUDED.og_description,
                           og_image_url = EXCLUDED.og_image_url,
                           twitter_card = EXCLUDED.twitter_card,
                           updated_at = now()
             RETURNING id`,
            [resolveTenantId(req), pageId, scope, metaTitle, metaDescription, canonicalUrl, ogTitle, ogDescription, ogImageUrl, twitterCard],
          );
        } else {
          // Global scope — just INSERT (no conflict target for NULL page_id)
          rows = await pgQuery<{ id: string }>(
            `INSERT INTO public.cms_seo
               (id, tenant_id, page_id, scope, meta_title, meta_description,
                canonical_url, og_title, og_description, og_image_url,
                twitter_card, created_at, updated_at)
             VALUES (gen_random_uuid(), $1, NULL, $2, $3, $4, $5, $6, $7, $8,
                     $9, now(), now())
             RETURNING id`,
            [resolveTenantId(req), scope, metaTitle, metaDescription, canonicalUrl, ogTitle, ogDescription, ogImageUrl, twitterCard],
          );
        }
        const seoId = rows[0]?.id ?? null;
        if (!seoId) {
          return NextResponse.json({ ok: false, error: "SEO metadata could not be saved" }, { status: 500 });
        }
        await auditAction({ action, domain: "crm", tableName: "cms_seo", recordId: seoId, afterData: { pageId, scope, metaTitle }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, seoId, pageId, scope, message: "SEO metadata updated" });
      }

      // ───────────────────────────────────────────────────────────────────
      // LEGAL WAIVERS
      // ───────────────────────────────────────────────────────────────────

      case "edit_legal_waivers": {
        // cms_edit_legal_waivers → edit_legal_waivers
        // Create or update a legal waiver / policy document. Writes the
        // `policies` table the public site actually renders (see
        // upsertPolicy above) — matched by slugified title.
        const title = String(payload.title || "Legal Waivers & Liability Release");
        const body = payload.body !== undefined ? String(payload.body) : null;
        const saved = await upsertPolicy(resolveTenantId(req), title, body);
        if (!saved.id) {
          return NextResponse.json({ ok: false, error: "Legal waiver page could not be saved" }, { status: 500 });
        }
        await auditAction({ action, domain: "crm", tableName: "policies", recordId: saved.id, afterData: { slug: saved.slug, title, created: saved.created }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, policyId: saved.id, slug: saved.slug, title, url: `/policies/${saved.slug}`, message: "Legal waiver updated — live on the public policies pages" });
      }

      // ───────────────────────────────────────────────────────────────────
      // GATEWAY SETTINGS
      // ───────────────────────────────────────────────────────────────────

      case "edit_gateway_settings": {
        // cms_edit_gateway_settings → edit_gateway_settings
        // Toggle or configure a payment gateway (Stripe, Square, etc.).
        // Updates the commerce_payment_methods row for the given method
        // code (e.g. 'stripe_card').
        const methodCode = String(payload.method_code || payload.code || "stripe_card");
        const active = payload.active !== undefined ? Boolean(payload.active) : null;
        const configuration = payload.configuration ? JSON.stringify(payload.configuration) : null;
        // If method_id is provided, use it; otherwise look up by code
        const methodId = payload.method_id ? String(payload.method_id) : null;
        let resolvedMethodId = methodId;
        if (!resolvedMethodId) {
          const mRows = await pgQuery<{ id: string }>(`SELECT id FROM public.commerce_payment_methods WHERE tenant_id = $1 AND code = $2 LIMIT 1`, [resolveTenantId(req), methodCode]);
          resolvedMethodId = mRows[0]?.id ?? null;
        }
        if (!resolvedMethodId) {
          return NextResponse.json({ ok: false, error: `Payment method '${methodCode}' not found` }, { status: 404 });
        }
        const updated = await pgExec(
          `UPDATE public.commerce_payment_methods
              SET active = COALESCE($1, active),
                  configuration = COALESCE($2::jsonb, configuration)
            WHERE id = $3::uuid AND tenant_id = $4`,
          [active, configuration, resolvedMethodId, resolveTenantId(req)],
        );
        await auditAction({ action, domain: "commerce", tableName: "commerce_payment_methods", recordId: resolvedMethodId, afterData: { methodCode, active, updated }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, methodId: resolvedMethodId, methodCode, active, updated, message: "Gateway settings updated" });
      }

      // ───────────────────────────────────────────────────────────────────
      // ADD PROMOTION — the palette Quick Action (cms-add-promotion).
      // Creates a cart-wide promotion on the real engine tables plus its
      // claim code (unless claim=automatic). Scoped deals are created
      // from the product/catalog generator, which posts targets.
      // ───────────────────────────────────────────────────────────────────

      case "add_promotion": {
        const tenant = resolveTenantId(req);
        const name = String(payload.name || "").trim();
        if (!name) return NextResponse.json({ ok: false, error: "Promotion name is required" }, { status: 400 });
        const code = (String(payload.code || name).toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40)) || "DEAL";
        const ptype = ["percent_off", "amount_off", "set_price"].includes(String(payload.promotion_type)) ? String(payload.promotion_type) : "percent_off";
        const value = Number(payload.value);
        if (!Number.isFinite(value) || value < 0) return NextResponse.json({ ok: false, error: "A numeric discount value is required" }, { status: 400 });
        const claim = payload.claim === "automatic" ? "automatic" : "code";
        const rows = await pgQuery(
          `INSERT INTO public.commerce_promotions (tenant_id, code, name, promotion_type, value, active, is_automatic, rules, actions)
           VALUES ($1, $2, $3, $4, $5, true, $6, '{}'::jsonb, '{}'::jsonb) RETURNING id`,
          [tenant, code, name, ptype, value, claim === "automatic"],
        );
        const promotionId = rows[0]?.id ? String(rows[0].id) : null;
        let couponCode: string | null = null;
        if (claim === "code" && promotionId) {
          couponCode = (String(payload.coupon_code || code).toUpperCase().replace(/\s+/g, "").slice(0, 40)) || code;
          await pgExec(
            `INSERT INTO public.commerce_coupons (tenant_id, promotion_id, code, status) VALUES ($1, $2, $3, 'active')`,
            [tenant, promotionId, couponCode],
          );
        }
        await auditAction({ action, domain: "commerce", tableName: "commerce_promotions", recordId: promotionId, afterData: { name, code, promotionType: ptype, value, claim, couponCode }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, promotionId, code, couponCode, message: claim === "automatic" ? "Automatic promotion created — it applies at the register on its own" : `Promotion created — customers claim it with code ${couponCode}` });
      }

      // ───────────────────────────────────────────────────────────────────
      // CMS OVERVIEW — read model for the CMS Management screen. Reads the
      // canonical stores the public site renders (cms_pages, cms_banners,
      // cms_navigation, cms_seo, cms_global_content[locale en-US],
      // gallery_photos) plus commerce_payment_methods for gateway toggles.
      // ───────────────────────────────────────────────────────────────────

      case "overview": {
        const [pages, banners, navigation, seo, globalContent, gallery, paymentMethods] = await Promise.all([
          pgQuery(`SELECT id, slug, title, page_type, status, is_published, updated_at FROM cms_pages WHERE tenant_id = $1 ORDER BY updated_at DESC LIMIT 50`, [resolveTenantId(req)]),
          pgQuery(`SELECT id, banner_type, placement, title, subtitle, cta_text, cta_url, image_url, is_active, sort_order FROM cms_banners WHERE tenant_id = $1 ORDER BY sort_order ASC, created_at ASC LIMIT 50`, [resolveTenantId(req)]),
          pgQuery(`SELECT id, menu_type, label, url, parent_id, sort_order, is_active FROM cms_navigation WHERE tenant_id = $1 ORDER BY menu_type ASC, sort_order ASC LIMIT 100`, [resolveTenantId(req)]),
          pgQuery(`SELECT id, page_slug, scope, meta_title, meta_description, og_title, og_description, canonical_url FROM cms_seo WHERE tenant_id = $1 ORDER BY scope ASC, page_slug ASC LIMIT 100`, [resolveTenantId(req)]),
          pgQuery(`SELECT id, content_key, content_type, value_text FROM cms_global_content WHERE tenant_id = $1 AND locale = 'en-US' ORDER BY content_key ASC LIMIT 100`, [resolveTenantId(req)]),
          pgQuery(`SELECT id, image_url, title, pet_name, sort_order FROM gallery_photos WHERE tenant_id = $1 ORDER BY sort_order ASC, created_at DESC LIMIT 24`, [resolveTenantId(req)]),
          pgQuery(`SELECT id, code, name, is_active FROM commerce_payment_methods WHERE tenant_id = $1 ORDER BY code ASC`, [resolveTenantId(req)]),
        ]);
        return NextResponse.json({
          ok: true,
          overview: {
            pages: pages.map((p: any) => ({ id: String(p.id), slug: p.slug, title: p.title, pageType: p.page_type ?? null, status: p.status, isPublished: !!p.is_published, updatedAt: p.updated_at })),
            banners: banners.map((b: any) => ({ id: String(b.id), bannerType: b.banner_type, placement: b.placement, title: b.title, subtitle: b.subtitle ?? null, ctaText: b.cta_text ?? null, ctaUrl: b.cta_url ?? null, imageUrl: b.image_url ?? null, isActive: !!b.is_active, sortOrder: Number(b.sort_order ?? 0) })),
            navigation: navigation.map((n: any) => ({ id: String(n.id), menuType: n.menu_type, label: n.label, url: n.url, parentId: n.parent_id ? String(n.parent_id) : null, sortOrder: Number(n.sort_order ?? 0), isActive: !!n.is_active })),
            seo: seo.map((s: any) => ({ id: String(s.id), pageSlug: s.page_slug, scope: s.scope, metaTitle: s.meta_title ?? null, metaDescription: s.meta_description ?? null, ogTitle: s.og_title ?? null, ogDescription: s.og_description ?? null, canonicalUrl: s.canonical_url ?? null })),
            globalContent: globalContent.map((g: any) => ({ id: String(g.id), contentKey: g.content_key, contentType: g.content_type, valueText: g.value_text ?? null })),
            gallery: gallery.map((g: any) => ({ id: String(g.id), imageUrl: g.image_url, title: g.title ?? null, petName: g.pet_name ?? null, sortOrder: Number(g.sort_order ?? 0) })),
            paymentMethods: paymentMethods.map((m: any) => ({ id: String(m.id), code: m.code, name: m.name ?? null, isActive: !!m.is_active })),
          },
        });
      }

      // ───────────────────────────────────────────────────────────────────
      // SERVICES CATALOG VIEW
      // ───────────────────────────────────────────────────────────────────

      case "services_catalog_view":
      case "catalog_view": {
        // cms_services_catalog_view → services_catalog_view
        // Read-only: list all active services from crm_services with their
        // default_price, duration, and category. Returns a structured array.
        const rows = await pgQuery<{
          id: string; name: string; code: string | null; description: string | null;
          category: string | null; default_price: string; default_duration_minutes: string;
          is_active: boolean; bookable_online: boolean;
        }>(
          `SELECT id, name, code, description, category,
                  default_price::text, default_duration_minutes::text,
                  is_active, bookable_online
             FROM public.crm_services
            WHERE tenant_id = $1 AND is_active = true
            ORDER BY category, name`,
          [resolveTenantId(req)],
        );
        const services = rows.map(r => ({
          id: r.id, name: r.name, code: r.code, description: r.description,
          category: r.category, defaultPrice: Number(r.default_price),
          defaultDurationMinutes: Number(r.default_duration_minutes),
          isActive: r.is_active, bookableOnline: r.bookable_online,
        }));
        // Surcharges written by edit_pricing_rules / add_surcharge live in
        // crm_surcharges — surface them here so the CMS catalog view reads
        // back what those actions wrote (previously nothing read the table
        // outside the writers).
        const surchargeRows = await pgQuery<{
          id: string; name: string; code: string | null; amount: string | null; percent: string | null;
          surcharge_type: string | null; auto_apply: boolean; is_active: boolean;
        }>(
          `SELECT id, name, code, amount::text, percent::text, surcharge_type, auto_apply, is_active
             FROM public.crm_surcharges
            WHERE tenant_id = $1
            ORDER BY name`,
          [resolveTenantId(req)],
        ).catch(() => []);
        const surcharges = surchargeRows.map(r => ({
          id: r.id, name: r.name, code: r.code,
          amount: r.amount !== null ? Number(r.amount) : null,
          percent: r.percent !== null ? Number(r.percent) : null,
          surchargeType: r.surcharge_type, autoApply: r.auto_apply, isActive: r.is_active,
        }));
        const result = {
          services,
          surcharges,
          totals: {
            totalServices: services.length,
            totalSurcharges: surcharges.length,
            categories: [...new Set(services.map(s => s.category).filter(Boolean))].length,
            avgPrice: services.length > 0 ? services.reduce((s, r) => s + r.defaultPrice, 0) / services.length : 0,
          },
        };
        await auditAction({ action, domain: "crm", tableName: "crm_services", recordId: null, afterData: { totals: result.totals }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, catalog: result });
      }

      case "edit_service": {
        const serviceId = String(payload.service_id || "");
        const name = payload.name ? String(payload.name) : null;
        const description = payload.description !== undefined ? String(payload.description) : null;
        const defaultPrice = payload.default_price !== undefined ? Number(payload.default_price) : null;
        const defaultDuration = payload.default_duration_minutes !== undefined ? Number(payload.default_duration_minutes) : null;
        const category = payload.category ? String(payload.category) : null;
        const bookableOnline = payload.bookable_online !== undefined ? Boolean(payload.bookable_online) : null;
        const isActive = payload.is_active !== undefined ? Boolean(payload.is_active) : null;
        const imageUrl = payload.image_url !== undefined ? String(payload.image_url) : null;
        const updated = await pgExec(
          `UPDATE public.crm_services
              SET name = COALESCE($1, name),
                  description = COALESCE($2, description),
                  default_price = COALESCE($3, default_price),
                  default_duration_minutes = COALESCE($4, default_duration_minutes),
                  category = COALESCE($5, category),
                  bookable_online = COALESCE($6, bookable_online),
                  is_active = COALESCE($7, is_active),
                  image_url = COALESCE($8, image_url),
                  updated_at = now()
            WHERE id = $9::uuid AND tenant_id = $10`,
          [name, description, defaultPrice, defaultDuration, category, bookableOnline, isActive, imageUrl, serviceId, resolveTenantId(req)],
        );
        await auditAction({ action, domain: "crm", tableName: "crm_services", recordId: serviceId, afterData: { name, defaultPrice, defaultDuration, updated }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, serviceId, updated });
      }

      case "add_package": {
        const name = String(payload.name || "Service Package");
        const description = payload.description ? String(payload.description) : null;
        const defaultPrice = Number(payload.default_price || 0);
        const defaultDuration = Number(payload.default_duration_minutes || 60);
        const code = String(payload.code || `PKG-${Date.now().toString(36).toUpperCase()}`);
        const bookableOnline = Boolean(payload.bookable_online ?? true);
        const rows = await pgQuery<{ id: string }>(
          `INSERT INTO public.crm_services
             (id, tenant_id, name, code, description, category, service_category,
              default_duration_minutes, default_price, deposit_required,
              default_deposit_amount, is_active, is_add_on, bookable_online, created_at, updated_at)
           VALUES (gen_random_uuid(), $1, $2, $3, $4, 'package', 'package',
                   $5, $6, false, 0, true, false, $7, now(), now())
           RETURNING id`,
          [resolveTenantId(req), name, code, description, defaultDuration, defaultPrice, bookableOnline],
        );
        const packageId = rows[0]?.id ?? null;
        if (!packageId) {
          return NextResponse.json({ ok: false, error: `Service package ${code} could not be created — the package was not saved` }, { status: 500 });
        }
        await auditAction({ action, domain: "crm", tableName: "crm_services", recordId: packageId, afterData: { name, code, defaultPrice, serviceCategory: "package" }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, packageId, name, code, defaultPrice, message: "Service package created" });
      }

      case "add_addon": {
        const name = String(payload.name || "Add-on Service");
        const description = payload.description ? String(payload.description) : null;
        const defaultPrice = Number(payload.default_price || 0);
        const defaultDuration = Number(payload.default_duration_minutes || 15);
        const code = String(payload.code || `ADD-${Date.now().toString(36).toUpperCase()}`);
        const parentServiceId = payload.parent_service_id ? String(payload.parent_service_id) : null;
        const bookableOnline = Boolean(payload.bookable_online ?? true);
        const rows = await pgQuery<{ id: string }>(
          `INSERT INTO public.crm_services
             (id, tenant_id, name, code, description, category, service_category,
              default_duration_minutes, default_price, deposit_required,
              default_deposit_amount, is_active, is_add_on, parent_service_id,
              bookable_online, created_at, updated_at)
           VALUES (gen_random_uuid(), $1, $2, $3, $4, 'add_on', 'add_on',
                   $5, $6, false, 0, true, true, $7::uuid, $8, now(), now())
           RETURNING id`,
          [resolveTenantId(req), name, code, description, defaultDuration, defaultPrice, parentServiceId, bookableOnline],
        );
        const addOnId = rows[0]?.id ?? null;
        if (!addOnId) {
          return NextResponse.json({ ok: false, error: `Add-on service ${code} could not be created — the add-on was not saved` }, { status: 500 });
        }
        await auditAction({ action, domain: "crm", tableName: "crm_services", recordId: addOnId, afterData: { name, code, defaultPrice, isAddOn: true, parentServiceId }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, addOnId, name, code, defaultPrice, message: "Add-on service created" });
      }

      case "edit_policies_page": {
        // Writes the `policies` table the public site renders (see
        // upsertPolicy above) — the payload's slug selects the policy by
        // its slugified title (e.g. slug 'cancellations' → "CANCELLATIONS").
        const title = String(payload.title || "Policies");
        const body = payload.body !== undefined ? String(payload.body) : null;
        const saved = await upsertPolicy(resolveTenantId(req), title, body);
        if (!saved.id) {
          return NextResponse.json({ ok: false, error: "Policies page could not be saved" }, { status: 500 });
        }
        await auditAction({ action, domain: "crm", tableName: "policies", recordId: saved.id, afterData: { slug: saved.slug, title, created: saved.created }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, policyId: saved.id, slug: saved.slug, title, url: `/policies/${saved.slug}`, message: "Policy updated — live on the public policies pages" });
      }

      // ───────────────────────────────────────────────────────────────────
      // SERVICES PAGE — GIFT CARDS / CREDITS BLOCK
      // (§4.1: no gift-card block existed in this case list at all. The
      // block's content lives in cms_global_content under
      // 'services_gift_cards_block' (value_json) — the store every CMS
      // surface reads — and the read case returns the live program
      // facts (active cards + outstanding liability) beside it so the
      // editor shows the real program, not a placeholder.)
      // ───────────────────────────────────────────────────────────────────

      case "gift_cards_block": {
        const tenant = resolveTenantId(req);
        const cfgRows = await pgQuery<{ value_json: unknown }>(
          `SELECT value_json FROM public.cms_global_content
            WHERE tenant_id = $1 AND content_key = 'services_gift_cards_block' AND locale = 'en-US' LIMIT 1`,
          [tenant],
        );
        const facts = await pgQuery<{ active_cards: number; liability: string }>(
          `SELECT COUNT(*) FILTER (WHERE status = 'active')::int AS active_cards,
                  COALESCE(SUM(balance) FILTER (WHERE status = 'active'), 0)::text AS liability
             FROM public.commerce_gift_cards WHERE tenant_id = $1`,
          [tenant],
        );
        return NextResponse.json({
          ok: true,
          block: (cfgRows[0]?.value_json as Record<string, unknown>) ?? {
            enabled: false, headline: "Gift Cards & Store Credit",
            body: "Give the gift of a fresh groom — gift cards and store credit are redeemable in-store and at the register.",
            ctaLabel: "Buy a Gift Card", ctaUrl: "/gift-cards",
          },
          program: { activeCards: facts[0]?.active_cards ?? 0, outstandingLiability: Number(facts[0]?.liability ?? 0) },
        });
      }

      case "edit_gift_cards_block": {
        const tenant = resolveTenantId(req);
        const block = {
          enabled: payload.enabled === true,
          headline: String(payload.headline || "Gift Cards & Store Credit").slice(0, 120),
          body: String(payload.body || "").slice(0, 600),
          ctaLabel: String(payload.cta_label || "Buy a Gift Card").slice(0, 60),
          ctaUrl: String(payload.cta_url || "/gift-cards").slice(0, 200),
        };
        const rows = await pgQuery<{ id: string }>(
          `INSERT INTO public.cms_global_content
             (id, tenant_id, content_key, label, value_text, value_json, content_group, locale, created_at, updated_at)
           VALUES (gen_random_uuid(), $1, 'services_gift_cards_block', 'Services Page — Gift Cards & Credits Block', NULL, $2::jsonb, 'services', 'en-US', now(), now())
           ON CONFLICT (tenant_id, content_key, locale)
           DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = now()
           RETURNING id`,
          [tenant, JSON.stringify(block)],
        );
        const blockId = rows[0]?.id ?? null;
        if (!blockId) {
          return NextResponse.json({ ok: false, error: "Gift cards block could not be saved" }, { status: 500 });
        }
        await auditAction({ action, domain: "crm", tableName: "cms_global_content", recordId: blockId, afterData: { contentKey: "services_gift_cards_block", enabled: block.enabled }, actorUserId: actorId, ipAddress: ip });
        return NextResponse.json({ ok: true, blockId, block, message: "Gift cards & credits block saved" });
      }

      default:
        return NextResponse.json({ error: `Unknown action: ${action} (short: ${shortAction})` }, { status: 400 });
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[cms/actions] ${action} failed:`, msg);
    return NextResponse.json({ error: msg, action }, { status: 500 });
  }
}
