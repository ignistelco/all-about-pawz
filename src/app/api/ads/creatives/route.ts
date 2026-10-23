import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { getCurrentUser } from "@/lib/auth/server";
import { orgIdForUser } from "@/lib/ads-server";

export const dynamic = "force-dynamic";

/**
 * /api/ads/creatives — the creative library's data path (Z4/Z6). The
 * only creative that could exist before BL-5 was the single inline one
 * written by the campaign POST; the library surfaces rendered mock
 * tables because no creative-list API existed.
 *
 * GET: every creative on the org's campaigns (with campaign name and
 *      live counters), newest first.
 * POST { campaign_id, headline, body, cta, image_url, companion_image,
 *        link_url }: add a creative to one of the org's campaigns —
 *      companion_image included, so the serve-side companion fallback
 *      (Z7) is finally writable from the portal.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const organizationId = await orgIdForUser(user.id);
    if (!organizationId) return NextResponse.json({ creatives: [] });
    const creatives = await pgQueryStrict(
      `SELECT cr.*, c.name AS campaign_name, c.status::text AS campaign_status
         FROM public.ad_creatives cr
         JOIN public.ad_campaigns c ON c.id = cr.campaign_id
        WHERE c.organization_id = $1
        ORDER BY cr.created_at DESC
        LIMIT 200`,
      [organizationId],
    );
    return NextResponse.json({ creatives });
  } catch {
    return NextResponse.json({ error: "creatives_unavailable" }, { status: 503 });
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
  const campaignId = String(body.campaign_id ?? "").trim();
  if (!campaignId) {
    return NextResponse.json({ error: "campaign_required" }, { status: 400 });
  }
  try {
    const organizationId = await orgIdForUser(user.id);
    if (!organizationId) return NextResponse.json({ error: "not_found" }, { status: 404 });
    const owned = await pgQueryStrict<{ id: string }>(
      `SELECT id FROM public.ad_campaigns WHERE id = $1 AND organization_id = $2 LIMIT 1`,
      [campaignId, organizationId],
    );
    if (!owned[0]) return NextResponse.json({ error: "not_found" }, { status: 404 });
    const linkUrl = String(body.link_url ?? body.destination_url ?? "/shop");
    const rows = await pgQueryStrict(
      `INSERT INTO public.ad_creatives
         (campaign_id, headline, body, cta, image_url, companion_image, audio_url, link_url, destination_url, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, 'active')
       RETURNING *`,
      [
        campaignId,
        body.headline != null ? String(body.headline) : null,
        body.body != null ? String(body.body) : null,
        String(body.cta ?? "Learn more"),
        body.image_url != null ? String(body.image_url) : null,
        body.companion_image != null ? String(body.companion_image) : null,
        body.audio_url != null ? String(body.audio_url) : null,
        linkUrl,
      ],
    );
    return NextResponse.json({ creative: rows[0] });
  } catch {
    return NextResponse.json({ error: "creative_create_unavailable" }, { status: 503 });
  }
}
