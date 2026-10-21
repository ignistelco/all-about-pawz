import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { MASTER_TENANT_ID } from "@/lib/site-tenant";

export const dynamic = "force-dynamic";

/**
 * GET /api/ads/serve?placement=<shop|pdp|...>
 *
 * The ad-serving endpoint for the Ad Center (public.ad_* tables). Returns
 * up to 3 creatives from ACTIVE campaigns (status enum), inside their
 * start/end window, whose ad groups target the requested placement (a
 * campaign with no groups, or a group listing the placement or 'all',
 * matches everywhere). Rotation is ORDER BY random().
 *
 * Every serve is recorded: one ad_analytics row per creative
 * (event_type 'impression', impressions = 1) and the creative's own
 * impressions counter is bumped. Recording is best-effort — it never
 * blocks or fails the response. No active campaigns -> { ads: [] }.
 */
export async function GET(req: Request) {
  const placement =
    new URL(req.url).searchParams.get("placement")?.trim() || "shop";
  try {
    const rows = await pgQueryStrict<{
      creative_id: string;
      campaign_id: string;
      campaign_name: string;
      headline: string | null;
      body: string | null;
      cta: string;
      image_url: string | null;
      link_url: string | null;
    }>(
      `SELECT cr.id AS creative_id,
              cr.campaign_id,
              c.name AS campaign_name,
              cr.headline,
              cr.body,
              cr.cta,
              COALESCE(cr.image_url, cr.companion_image) AS image_url,
              COALESCE(cr.link_url, cr.destination_url) AS link_url
         FROM public.ad_creatives cr
         JOIN public.ad_campaigns c ON c.id = cr.campaign_id
        WHERE c.tenant_id = $2
          AND c.status = 'active'
          AND cr.status = 'active'
          AND (c.start_date IS NULL OR c.start_date <= now())
          AND (c.end_date IS NULL OR c.end_date >= now())
          AND (
            NOT EXISTS (SELECT 1 FROM public.ad_groups g WHERE g.campaign_id = c.id)
            OR EXISTS (
              SELECT 1 FROM public.ad_groups g
               WHERE g.campaign_id = c.id
                 AND (g.placements IS NULL OR $1 = ANY(g.placements) OR 'all' = ANY(g.placements))
            )
            OR EXISTS (
              SELECT 1 FROM public.ad_campaign_placements cp
                JOIN public.ad_placements p ON p.id = cp.placement_id
               WHERE cp.campaign_id = c.id
                 AND p.active = true
                 AND (p.key = $1 OR p.key = 'all')
            )
          )
        ORDER BY random()
        LIMIT 3`,
      [placement, MASTER_TENANT_ID],
    );

    // Impression recording — best-effort, never blocks the response.
    for (const row of rows) {
      pgQueryStrict(
        `INSERT INTO public.ad_analytics
           (campaign_id, creative_id, event_type, placement, impressions, clicks, reach, spend, conversions)
         VALUES ($1, $2, 'impression', $3, 1, 0, 0, 0, 0)`,
        [row.campaign_id, row.creative_id, placement],
      ).catch(() => undefined);
      pgQueryStrict(
        `UPDATE public.ad_creatives SET impressions = impressions + 1 WHERE id = $1`,
        [row.creative_id],
      ).catch(() => undefined);
    }

    return NextResponse.json({
      placement,
      ads: rows.map((row) => ({
        creative_id: row.creative_id,
        campaign_id: row.campaign_id,
        campaign_name: row.campaign_name,
        headline: row.headline,
        body: row.body,
        cta: row.cta,
        image_url: row.image_url,
        link_url: row.link_url,
        click_url: `/api/ads/click/${row.creative_id}`,
      })),
    });
  } catch {
    return NextResponse.json({ placement, ads: [] }, { status: 503 });
  }
}
