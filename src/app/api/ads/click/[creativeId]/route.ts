import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";

export const dynamic = "force-dynamic";

/**
 * GET /api/ads/click/:creativeId — records the click in ad_analytics
 * (event_type 'click', clicks = 1) and bumps the creative's counter,
 * then 307-redirects to the creative's link_url (fallback "/shop").
 * Recording is best-effort; the redirect always happens.
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ creativeId: string }> },
) {
  const { creativeId } = await params;
  let destination = "/shop";
  try {
    const rows = await pgQueryStrict<{
      campaign_id: string;
      link_url: string | null;
    }>(
      `SELECT campaign_id, COALESCE(link_url, destination_url) AS link_url
         FROM public.ad_creatives WHERE id = $1 LIMIT 1`,
      [creativeId],
    );
    const creative = rows[0];
    if (creative) {
      if (creative.link_url) destination = creative.link_url;
      pgQueryStrict(
        `INSERT INTO public.ad_analytics
           (campaign_id, creative_id, event_type, impressions, clicks, reach, spend, conversions)
         VALUES ($1, $2, 'click', 0, 1, 0, 0, 0)`,
        [creative.campaign_id, creativeId],
      ).catch(() => undefined);
      pgQueryStrict(
        `UPDATE public.ad_creatives
            SET clicks = clicks + 1,
                ctr = CASE WHEN impressions > 0
                           THEN (clicks + 1)::double precision / impressions
                           ELSE ctr END
          WHERE id = $1`,
        [creativeId],
      ).catch(() => undefined);
    }
  } catch {
    // fall through to the default destination
  }
  const dest = destination.startsWith("http")
    ? destination
    : new URL(destination, req.url).toString();
  return NextResponse.redirect(dest, 307);
}
