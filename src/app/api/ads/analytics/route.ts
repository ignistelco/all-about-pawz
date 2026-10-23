import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { MASTER_TENANT_ID } from "@/lib/site-tenant";
import { getCurrentUser } from "@/lib/auth/server";
import { orgIdForUser } from "@/lib/ads-server";

export const dynamic = "force-dynamic";

/**
 * GET /api/ads/analytics — AA1/AA2 data: real performance metrics from
 * public.ad_analytics. Totals (spend, impressions, clicks, CTR,
 * conversions, CPA), per-campaign rows, and per-placement rows.
 * Signed-in advertisers only. Zeros are honest zeros.
 *
 * Scoping (B11.3 FIX): every aggregate is restricted to the caller's
 * OWN organization — the same org scoping the campaigns API always
 * had. Before this fix the route aggregated all master-tenant
 * campaigns for any signed-in user, so one advertiser could read every
 * other advertiser's totals. An advertiser with no organization yet
 * reads honest zeros, never the platform's numbers.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const organizationId = await orgIdForUser(user.id);
    if (!organizationId) {
      return NextResponse.json({
        totals: { impressions: 0, clicks: 0, conversions: 0, spend: 0, reach: 0, ctr: 0, cpa: 0 },
        byCampaign: [],
        byPlacement: [],
      });
    }
    const [totals, byCampaign, byPlacement] = await Promise.all([
      pgQueryStrict<{
        impressions: number; clicks: number; conversions: number; spend: number; reach: number;
      }>(
        `SELECT COALESCE(SUM(a.impressions),0)::int AS impressions,
                COALESCE(SUM(a.clicks),0)::int AS clicks,
                COALESCE(SUM(a.conversions),0)::int AS conversions,
                COALESCE(SUM(a.spend),0)::float AS spend,
                COUNT(DISTINCT a.viewer_key)::int AS reach
           FROM public.ad_analytics a
           JOIN public.ad_campaigns c ON c.id = a.campaign_id
          WHERE c.tenant_id = $1 AND c.organization_id = $2`,
        [MASTER_TENANT_ID, organizationId],
      ),
      pgQueryStrict(
        `SELECT c.id, c.name, c.status::text AS status, c.objective::text AS objective,
                COALESCE(SUM(a.impressions),0)::int AS impressions,
                COALESCE(SUM(a.clicks),0)::int AS clicks,
                COALESCE(SUM(a.conversions),0)::int AS conversions,
                COALESCE(SUM(a.spend),0)::float AS spend,
                COUNT(DISTINCT a.viewer_key)::int AS reach,
                (SELECT count(*)::int FROM public.ad_leads l WHERE l.campaign_id = c.id) AS leads
           FROM public.ad_campaigns c
           LEFT JOIN public.ad_analytics a ON a.campaign_id = c.id
          WHERE c.tenant_id = $1 AND c.organization_id = $2
          GROUP BY c.id
          ORDER BY impressions DESC`,
        [MASTER_TENANT_ID, organizationId],
      ),
      pgQueryStrict(
        `SELECT a.placement,
                COALESCE(SUM(a.impressions),0)::int AS impressions,
                COALESCE(SUM(a.clicks),0)::int AS clicks,
                COALESCE(SUM(a.spend),0)::float AS spend
           FROM public.ad_analytics a
           JOIN public.ad_campaigns c ON c.id = a.campaign_id
          WHERE c.tenant_id = $1 AND c.organization_id = $2
          GROUP BY a.placement
          ORDER BY impressions DESC`,
        [MASTER_TENANT_ID, organizationId],
      ),
    ]);
    const t = totals[0] ?? { impressions: 0, clicks: 0, conversions: 0, spend: 0, reach: 0 };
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
