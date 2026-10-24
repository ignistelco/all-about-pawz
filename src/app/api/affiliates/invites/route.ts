import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { pgQueryStrict } from "@/lib/pg";
import { MASTER_TENANT_ID } from "@/lib/site-tenant";
import { getCurrentUser } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

// ============================================================================
// §06 Shop Invites — curated product/collection invites an affiliate
// shares as a public landing page (/invite/<code>). Every invite owns a
// real affiliate_link whose destination is the landing page, so the
// share URL (/r/<link code>) rides the platform's existing attribution:
// the click is recorded, the aap_aff cookie is set, and checkout
// conversions resolve back to this affiliate exactly like any link.
// Views and product clicks on the landing land in
// public.affiliate_invite_events and are counted here.
// ============================================================================

const INVITE_TYPES = [
  "product",
  "collection",
  "shop",
  "category",
  "brand",
  "bundle",
  "curated",
] as const;

async function ownProfile(email: string) {
  const rows = await pgQueryStrict<{ id: string; status: string }>(
    `SELECT id, status FROM public.affiliate_profiles WHERE email = $1 LIMIT 1`,
    [email.toLowerCase()],
  );
  return rows[0] ?? null;
}

function approved(p: { status: string }) {
  return p.status === "active" || p.status === "approved";
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/affiliates/invites — the affiliate's invites with view/click
 * counts and their share (link) codes. ?q=<text> instead returns product
 * search results for the invite builder (sellable catalog items).
 */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user?.email) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const profile = await ownProfile(user.email);
    if (!profile) return NextResponse.json({ error: "no_application" }, { status: 403 });

    const q = new URL(req.url).searchParams.get("q");
    if (q !== null) {
      const term = q.trim().slice(0, 80);
      const products = term
        ? await pgQueryStrict(
            `SELECT i.id, i.name, i.brand, p.price::float AS price,
                    i.metadata->>'slug' AS slug
               FROM public.commerce_catalog_items i
               LEFT JOIN public.commerce_prices p
                 ON p.catalog_item_id = i.id AND p.tenant_id = i.tenant_id
              WHERE i.tenant_id = $1 AND i.active = true
                AND i.ecommerce_enabled = true AND i.sellable = true
                AND (i.name ILIKE $2 OR i.brand ILIKE $2)
              ORDER BY i.is_best_seller DESC, i.name ASC LIMIT 12`,
            [MASTER_TENANT_ID, `%${term}%`],
          )
        : [];
      return NextResponse.json({ products });
    }

    const invites = await pgQueryStrict(
      `SELECT inv.id, inv.code, inv.title, inv.message, inv.invite_type,
              inv.product_ids, inv.expires_at, inv.status, inv.created_at,
              l.code AS link_code,
              COALESCE(e.views, 0)::int AS views,
              COALESCE(e.clicks, 0)::int AS product_clicks
         FROM public.affiliate_invites inv
         LEFT JOIN public.affiliate_links l ON l.id = inv.link_id
         LEFT JOIN (
           SELECT invite_id,
                  count(*) FILTER (WHERE kind = 'view') AS views,
                  count(*) FILTER (WHERE kind = 'click') AS clicks
             FROM public.affiliate_invite_events GROUP BY invite_id
         ) e ON e.invite_id = inv.id
        WHERE inv.affiliate_id = $1
        ORDER BY inv.created_at DESC LIMIT 100`,
      [profile.id],
    );
    return NextResponse.json({ invites });
  } catch {
    return NextResponse.json({ error: "invites_unavailable" }, { status: 503 });
  }
}

/**
 * POST /api/affiliates/invites — create an invite and its attribution
 * link. Body { title, message?, invite_type?, product_ids?, expires_at? }.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user?.email) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const title = String(body.title ?? "").trim().slice(0, 120);
  if (!title) return NextResponse.json({ error: "title_required" }, { status: 400 });
  const message = String(body.message ?? "").trim().slice(0, 600) || null;
  const inviteType = INVITE_TYPES.includes(body.invite_type as (typeof INVITE_TYPES)[number])
    ? (body.invite_type as string)
    : "curated";
  const productIds = Array.isArray(body.product_ids)
    ? body.product_ids.map((v) => String(v)).filter((v) => UUID_RE.test(v)).slice(0, 60)
    : [];
  let expiresAt: string | null = null;
  if (body.expires_at) {
    const d = new Date(String(body.expires_at));
    if (!Number.isNaN(d.getTime())) expiresAt = d.toISOString();
  }
  try {
    const profile = await ownProfile(user.email);
    if (!profile) return NextResponse.json({ error: "no_application" }, { status: 403 });
    if (!approved(profile)) {
      return NextResponse.json({ error: "not_approved" }, { status: 403 });
    }
    const code = randomBytes(6).toString("hex");
    const linkCode = randomBytes(5).toString("hex");
    const linkRows = await pgQueryStrict<{ id: string }>(
      `INSERT INTO public.affiliate_links (tenant_id, affiliate_id, code, destination, label)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [MASTER_TENANT_ID, profile.id, linkCode, `/invite/${code}`, `Invite: ${title}`],
    );
    const rows = await pgQueryStrict(
      `INSERT INTO public.affiliate_invites
         (tenant_id, affiliate_id, link_id, code, title, message, invite_type, product_ids, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, code, title, message, invite_type, product_ids, expires_at, status, created_at`,
      [
        MASTER_TENANT_ID,
        profile.id,
        linkRows[0].id,
        code,
        title,
        message,
        inviteType,
        productIds,
        expiresAt,
      ],
    );
    return NextResponse.json({ invite: { ...rows[0], link_code: linkCode } });
  } catch {
    return NextResponse.json({ error: "invites_unavailable" }, { status: 503 });
  }
}

/** PATCH /api/affiliates/invites — edit own invite (title/message/expiry/status). */
export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user?.email) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const id = String(body.id ?? "");
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "id_required" }, { status: 400 });
  const sets: string[] = [];
  const vals: unknown[] = [];
  const push = (col: string, v: unknown) => {
    vals.push(v);
    sets.push(`${col} = $${vals.length}`);
  };
  if (typeof body.title === "string" && body.title.trim()) push("title", body.title.trim().slice(0, 120));
  if (typeof body.message === "string") push("message", body.message.trim().slice(0, 600) || null);
  if (body.status === "active" || body.status === "archived") push("status", body.status);
  if (body.expires_at === null) push("expires_at", null);
  else if (body.expires_at) {
    const d = new Date(String(body.expires_at));
    if (!Number.isNaN(d.getTime())) push("expires_at", d.toISOString());
  }
  if (!sets.length) return NextResponse.json({ error: "nothing_to_update" }, { status: 400 });
  try {
    const profile = await ownProfile(user.email);
    if (!profile) return NextResponse.json({ error: "no_application" }, { status: 403 });
    vals.push(id, profile.id);
    const rows = await pgQueryStrict(
      `UPDATE public.affiliate_invites
          SET ${sets.join(", ")}, updated_at = now()
        WHERE id = $${vals.length - 1} AND affiliate_id = $${vals.length}
        RETURNING id, status, title`,
      vals,
    );
    if (!rows.length) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json({ invite: rows[0] });
  } catch {
    return NextResponse.json({ error: "invites_unavailable" }, { status: 503 });
  }
}

/** DELETE /api/affiliates/invites?id= — delete own invite, its events, and its link. */
export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user?.email) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "id_required" }, { status: 400 });
  try {
    const profile = await ownProfile(user.email);
    if (!profile) return NextResponse.json({ error: "no_application" }, { status: 403 });
    const rows = await pgQueryStrict<{ link_id: string | null }>(
      `SELECT link_id FROM public.affiliate_invites WHERE id = $1 AND affiliate_id = $2`,
      [id, profile.id],
    );
    if (!rows.length) return NextResponse.json({ error: "not_found" }, { status: 404 });
    await pgQueryStrict(`DELETE FROM public.affiliate_invite_events WHERE invite_id = $1`, [id]);
    await pgQueryStrict(
      `DELETE FROM public.affiliate_invites WHERE id = $1 AND affiliate_id = $2`,
      [id, profile.id],
    );
    if (rows[0].link_id) {
      await pgQueryStrict(`DELETE FROM public.affiliate_links WHERE id = $1`, [rows[0].link_id]);
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "invites_unavailable" }, { status: 503 });
  }
}
