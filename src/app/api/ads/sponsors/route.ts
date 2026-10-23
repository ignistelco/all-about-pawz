import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { getCurrentUser } from "@/lib/auth/server";
import { orgIdForUser } from "@/lib/ads-server";

export const dynamic = "force-dynamic";

/**
 * /api/ads/sponsors — direct sponsor campaign manager
 * (ad_sponsor_campaigns, U18). The table existed live with zero code
 * references. A sponsor record attaches sponsor identity + disclosure
 * + flight dates to one of the org's campaigns; status is the
 * lifecycle (draft → active → paused → ended).
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const organizationId = await orgIdForUser(user.id);
    if (!organizationId) return NextResponse.json({ sponsors: [] });
    const sponsors = await pgQueryStrict(
      `SELECT s.id, s.campaign_id, s.sponsor_name, s.sponsor_logo_url, s.sponsor_url,
              s.disclosure, s.starts_at, s.ends_at, s.status, s.created_at, s.updated_at,
              c.name AS campaign_name
         FROM public.ad_sponsor_campaigns s
         JOIN public.ad_campaigns c ON c.id = s.campaign_id
        WHERE c.organization_id = $1
        ORDER BY s.created_at DESC
        LIMIT 100`,
      [organizationId],
    );
    return NextResponse.json({ sponsors });
  } catch {
    return NextResponse.json({ error: "sponsors_unavailable" }, { status: 503 });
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
  const sponsorName = String(body.sponsor_name ?? "").trim();
  if (!campaignId || !sponsorName)
    return NextResponse.json({ error: "campaign_and_sponsor_required" }, { status: 400 });
  try {
    const organizationId = await orgIdForUser(user.id);
    if (!organizationId) return NextResponse.json({ error: "not_found" }, { status: 404 });
    const owned = await pgQueryStrict<{ id: string }>(
      `SELECT id FROM public.ad_campaigns WHERE id = $1 AND organization_id = $2`,
      [campaignId, organizationId],
    );
    if (!owned[0]) return NextResponse.json({ error: "campaign_not_found" }, { status: 404 });
    const rows = await pgQueryStrict(
      `INSERT INTO public.ad_sponsor_campaigns
         (campaign_id, sponsor_name, sponsor_logo_url, sponsor_url, disclosure, starts_at, ends_at, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft')
       RETURNING id, campaign_id, sponsor_name, sponsor_logo_url, sponsor_url, disclosure, starts_at, ends_at, status, created_at, updated_at`,
      [
        campaignId,
        sponsorName,
        body.sponsor_logo_url ? String(body.sponsor_logo_url) : null,
        body.sponsor_url ? String(body.sponsor_url) : null,
        body.disclosure ? String(body.disclosure) : null,
        body.starts_at ? String(body.starts_at) : null,
        body.ends_at ? String(body.ends_at) : null,
      ],
    );
    return NextResponse.json({ sponsor: rows[0] });
  } catch {
    return NextResponse.json({ error: "sponsor_create_unavailable" }, { status: 503 });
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
  const status = String(body.status ?? "");
  if (!id || !["draft", "active", "paused", "ended"].includes(status))
    return NextResponse.json({ error: "invalid_status" }, { status: 400 });
  try {
    const organizationId = await orgIdForUser(user.id);
    if (!organizationId) return NextResponse.json({ error: "not_found" }, { status: 404 });
    const rows = await pgQueryStrict(
      `UPDATE public.ad_sponsor_campaigns s SET status = $3, updated_at = now()
         FROM public.ad_campaigns c
        WHERE s.id = $1 AND s.campaign_id = c.id AND c.organization_id = $2
        RETURNING s.id, s.status`,
      [id, organizationId, status],
    );
    if (!rows[0]) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json({ sponsor: rows[0] });
  } catch {
    return NextResponse.json({ error: "sponsor_update_unavailable" }, { status: 503 });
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
      `DELETE FROM public.ad_sponsor_campaigns s
        USING public.ad_campaigns c
        WHERE s.id = $1 AND s.campaign_id = c.id AND c.organization_id = $2
        RETURNING s.id`,
      [id, organizationId],
    );
    if (!rows[0]) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json({ deleted: true });
  } catch {
    return NextResponse.json({ error: "sponsor_delete_unavailable" }, { status: 503 });
  }
}
