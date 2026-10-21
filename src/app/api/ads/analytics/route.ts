import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { MASTER_TENANT_ID } from "@/lib/site-tenant";
import { getCurrentUser } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/ads/analytics — AA1/AA2 data: real performance metrics from
 * public.ad_analytics for the master tenant. Totals (spend, impressions,
 * clicks, CTR, conversions, CPA), per-campaign rows, and per-placement
 * rows. Signed-in advertisers only. Zeros are honest zeros.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const [totals, byCampaign, byPlacement] = await Promise.all([
      pgQueryStrict<{
        impressions: number; clicks: number; conversions: number; spend: number;
      }>(
        `SELECT COALESCE(SUM(a.impressions),0)::int AS impressions,
                COALESCE(SUM(a.clicks),0)::int AS clicks,
                COALESCE(SUM(a.conversions),0)::int AS conversions,
                COALESCE(SUM(a.spend),0)::float AS spend
           FROM public.ad_analytics a
           JOIN public.ad_campaigns c ON c.id = a.campaign_id
          WHERE c.tenant_id = $1`,
        [MASTER_TENANT_ID],
      ),
      pgQueryStrict(
        `SELECT c.id, c.name, c.status::text AS status, c.objective::text AS objective,
                COALESCE(SUM(a.impressions),0)::int AS impressions,
                COALESCE(SUM(a.clicks),0)::int AS clicks,
                COALESCE(SUM(a.conversions),0)::int AS conversions,
                COALESCE(SUM(a.spend),0)::float AS spend,
                (SELECT count(*)::int FROM public.ad_leads l WHERE l.campaign_id = c.id) AS leads
           FROM public.ad_campaigns c
           LEFT JOIN public.ad_analytics a ON a.campaign_id = c.id
          WHERE c.tenant_id = $1
          GROUP BY c.id
          ORDER BY impressions DESC`,
        [MASTER_TENANT_ID],
      ),
      pgQueryStrict(
        `SELECT a.placement,
                COALESCE(SUM(a.impressions),0)::int AS impressions,
                COALESCE(SUM(a.clicks),0)::int AS clicks,
                COALESCE(SUM(a.spend),0)::float AS spend
           FROM public.ad_analytics a
           JOIN public.ad_campaigns c ON c.id = a.campaign_id
          WHERE c.tenant_id = $1
          GROUP BY a.placement
          ORDER BY impressions DESC`,
        [MASTER_TENANT_ID],
      ),
    ]);
    const t = totals[0] ?? { impressions: 0, clicks: 0, conversions: 0, spend: 0 };
    return NextResponse.json({
      totals: {
        ...t,
        ctr: t.impressions > 0 ? t.clicks / t.impressions : 0,
        cpa: t.conversions > 0 ? t.spend / t.conversions : 0,
      },
      byCampaign,
      byPlacement,
    });
  } catch {
    return NextResponse.json({ error: "analytics_unavailable" }, { status: 503 });
  }
}
