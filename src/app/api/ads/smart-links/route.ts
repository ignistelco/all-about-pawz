import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { getCurrentUser } from "@/lib/auth/server";
import { orgIdForUser } from "@/lib/ads-server";

export const dynamic = "force-dynamic";

/**
 * /api/ads/smart-links — smart links & pre-save (ad_smart_links, W8).
 * The table existed live with zero code references. A smart link hangs
 * off one of the org's campaigns; the public /l/[slug] route resolves
 * it, counts the click on this row, and redirects to the destination.
 */
function slugify(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  const rand = Math.random().toString(36).slice(2, 8);
  return base ? `${base}-${rand}` : rand;
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const organizationId = await orgIdForUser(user.id);
    if (!organizationId) return NextResponse.json({ links: [] });
    const links = await pgQueryStrict(
      `SELECT l.id, l.campaign_id, l.slug, l.destination_url, l.title, l.metadata,
              l.clicks, l.active, l.created_at, l.updated_at, c.name AS campaign_name
         FROM public.ad_smart_links l
         JOIN public.ad_campaigns c ON c.id = l.campaign_id
        WHERE c.organization_id = $1
        ORDER BY l.created_at DESC
        LIMIT 100`,
      [organizationId],
    );
    return NextResponse.json({ links });
  } catch {
    return NextResponse.json({ error: "smart_links_unavailable" }, { status: 503 });
  }
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const campaignId = String(body.campaign_id ?? "");
  const destination = String(body.destination_url ?? "").trim();
  const title = String(body.title ?? "").trim();
  if (!campaignId || !destination || !title)
    return NextResponse.json({ error: "campaign_destination_title_required" }, { status: 400 });
  if (!/^https?:\/\//i.test(destination))
    return NextResponse.json({ error: "destination_must_be_http_url" }, { status: 400 });
  try {
    const organizationId = await orgIdForUser(user.id);
    if (!organizationId) return NextResponse.json({ error: "not_found" }, { status: 404 });
    const owned = await pgQueryStrict<{ id: string }>(
      `SELECT id FROM public.ad_campaigns WHERE id = $1 AND organization_id = $2`,
      [campaignId, organizationId],
    );
    if (!owned[0]) return NextResponse.json({ error: "campaign_not_found" }, { status: 404 });
    const rows = await pgQueryStrict(
      `INSERT INTO public.ad_smart_links (campaign_id, slug, destination_url, title, metadata)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       RETURNING id, campaign_id, slug, destination_url, title, metadata, clicks, active, created_at, updated_at`,
      [
        campaignId,
        slugify(title),
        destination,
        title,
        JSON.stringify(body.metadata ?? {}),
      ],
    );
    return NextResponse.json({ link: rows[0] });
  } catch {
    return NextResponse.json({ error: "smart_link_create_unavailable" }, { status: 503 });
  }
}

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const id = String(body.id ?? "");
  if (!id || body.active === undefined)
    return NextResponse.json({ error: "id_and_active_required" }, { status: 400 });
  try {
    const organizationId = await orgIdForUser(user.id);
    if (!organizationId) return NextResponse.json({ error: "not_found" }, { status: 404 });
    const rows = await pgQueryStrict(
      `UPDATE public.ad_smart_links l SET active = $3, updated_at = now()
        FROM public.ad_campaigns c
       WHERE l.id = $1 AND l.campaign_id = c.id AND c.organization_id = $2
       RETURNING l.id, l.active`,
      [id, organizationId, body.active === true],
    );
    if (!rows[0]) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json({ link: rows[0] });
  } catch {
    return NextResponse.json({ error: "smart_link_update_unavailable" }, { status: 503 });
  }
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id_required" }, { status: 400 });
  try {
    const organizationId = await orgIdForUser(user.id);
    if (!organizationId) return NextResponse.json({ error: "not_found" }, { status: 404 });
    const rows = await pgQueryStrict(
      `DELETE FROM public.ad_smart_links l
        USING public.ad_campaigns c
        WHERE l.id = $1 AND l.campaign_id = c.id AND c.organization_id = $2
        RETURNING l.id`,
      [id, organizationId],
    );
    if (!rows[0]) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json({ deleted: true });
  } catch {
    return NextResponse.json({ error: "smart_link_delete_unavailable" }, { status: 503 });
  }
}
