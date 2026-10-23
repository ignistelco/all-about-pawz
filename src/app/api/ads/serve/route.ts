import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { MASTER_TENANT_ID } from "@/lib/site-tenant";
import {
  VIEWER_COOKIE,
  campaignFrequencyCap,
  evaluateTargeting,
  normalizeTargeting,
  resolveViewerKey,
  viewerContextFromRequest,
  viewerImpressionsInWindow,
} from "@/lib/ads-server";

export const dynamic = "force-dynamic";

/**
 * GET /api/ads/serve?placement=<key>[&state=TN]
 *
 * The ad-serving endpoint for the Ad Center (public.ad_* tables). Returns
 * up to 3 creatives from ACTIVE campaigns inside their start/end window
 * whose placement matches (ad-group placements, campaign placements, or
 * 'all'), whose GROUP TARGETING matches this viewer, and whose frequency
 * cap for this viewer is not exhausted.
 *
 * Viewer identity (B11.4): the request carries one — the signed-in user
 * id, or the aapw_avid anonymous cookie this route sets — and every
 * impression row records it (ad_analytics.viewer_key), which is what the
 * frequency-cap counts read. Targeting (ad_groups.targeting, written at
 * campaign creation) is evaluated per request on the dimensions the
 * request itself proves: device (User-Agent), language
 * (Accept-Language), location (state signal: ?state= or none).
 *
 * Budgets: lifetime cap and DAILY cap both gate delivery — today's
 * accrued spend is summed from ad_analytics, so a daily budget can no
 * longer be stored-but-never-enforced (Y7).
 *
 * Every serve is recorded: one ad_analytics row per creative
 * (event_type 'impression', impressions = 1) and the creative's counter
 * is bumped. Recording is best-effort — it never blocks the response.
 * No eligible campaigns -> { ads: [] }.
 */
export async function GET(req: Request) {
  const placement =
    new URL(req.url).searchParams.get("placement")?.trim() || "shop";
  const viewer = viewerContextFromRequest(req);
  const { key: viewerKey, newAnonId } = await resolveViewerKey(req);

  const respond = (body: unknown, status = 200) => {
    const res = NextResponse.json(body, { status });
    if (newAnonId) {
      res.cookies.set(VIEWER_COOKIE, newAnonId, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
      });
    }
    return res;
  };

  try {
    const rows = await pgQueryStrict<{
      creative_id: string;
      campaign_id: string;
      campaign_name: string;
      objective: string;
      headline: string | null;
      body: string | null;
      cta: string;
      image_url: string | null;
      link_url: string | null;
      groups: Array<{ placements: string[] | null; targeting: unknown }> | null;
      via_campaign_placement: boolean;
    }>(
      `SELECT cr.id AS creative_id,
              cr.campaign_id,
              c.name AS campaign_name,
              c.objective::text AS objective,
              cr.headline,
              cr.body,
              cr.cta,
              COALESCE(cr.image_url, cr.companion_image) AS image_url,
              COALESCE(cr.link_url, cr.destination_url) AS link_url,
              (SELECT jsonb_agg(jsonb_build_object('placements', g.placements, 'targeting', g.targeting))
                 FROM public.ad_groups g WHERE g.campaign_id = c.id) AS groups,
              EXISTS (
                SELECT 1 FROM public.ad_campaign_placements cp
                  JOIN public.ad_placements p ON p.id = cp.placement_id
                 WHERE cp.campaign_id = c.id AND p.active = true
                   AND (p.key = $1 OR p.key = 'all')
              ) AS via_campaign_placement
         FROM public.ad_creatives cr
         JOIN public.ad_campaigns c ON c.id = cr.campaign_id
        WHERE c.tenant_id = $2
          AND c.status = 'active'
          AND cr.status = 'active'
          AND (c.lifetime_budget IS NULL OR c.lifetime_budget <= 0 OR c.spent < c.lifetime_budget)
          AND (c.daily_budget IS NULL OR c.daily_budget <= 0 OR
               (SELECT COALESCE(SUM(a.spend),0) FROM public.ad_analytics a
                 WHERE a.campaign_id = c.id
                   AND a.created_at >= date_trunc('day', now())) < c.daily_budget)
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
        LIMIT 12`,
      [placement, MASTER_TENANT_ID],
    );

    // Targeting + frequency eligibility, per campaign (a creative is
    // eligible when any of its campaign's placement-matching groups
    // targets this viewer, or the campaign matched via a bare campaign
    // placement / has no groups at all).
    const eligible: typeof rows = [];
    const campaignChecked = new Map<string, boolean>();
    for (const row of rows) {
      let ok = campaignChecked.get(row.campaign_id);
      if (ok === undefined) {
        ok = await campaignEligible(row, placement, viewer, viewerKey);
        campaignChecked.set(row.campaign_id, ok);
      }
      if (ok) eligible.push(row);
      if (eligible.length >= 3) break;
    }

    // Split testing (Y4) — a campaign with ad_campaign_splits rows
    // assigns each viewer one variant deterministically: a hash of the
    // viewer key + campaign walks the variant weights, and only that
    // variant's creative serves for the campaign. Impressions still
    // record per creative below, which is how the test is measured.
    const splitCampaignIds = [...new Set(eligible.map((r) => r.campaign_id))];
    if (splitCampaignIds.length) {
      const splitRows = await pgQueryStrict<{
        campaign_id: string;
        creative_id: string;
        weight: number;
      }>(
        `SELECT campaign_id, creative_id, weight
           FROM public.ad_campaign_splits
          WHERE campaign_id = ANY($1)
          ORDER BY variant`,
        [splitCampaignIds],
      ).catch(() => [] as Array<{ campaign_id: string; creative_id: string; weight: number }>);
      if (splitRows.length) {
        const byCampaign = new Map<string, typeof splitRows>();
        for (const s of splitRows) {
          const arr = byCampaign.get(s.campaign_id) ?? [];
          arr.push(s);
          byCampaign.set(s.campaign_id, arr);
        }
        for (let i = eligible.length - 1; i >= 0; i--) {
          const variants = byCampaign.get(eligible[i].campaign_id);
          if (!variants) continue;
          const total = variants.reduce((a, v) => a + Number(v.weight || 0), 0);
          if (total <= 0) continue;
          let h = 0;
          const seed = `${viewerKey}:${eligible[i].campaign_id}`;
          for (let j = 0; j < seed.length; j++) h = (h * 31 + seed.charCodeAt(j)) >>> 0;
          let pick = h % total;
          let chosen = variants[variants.length - 1].creative_id;
          for (const v of variants) {
            pick -= Number(v.weight || 0);
            if (pick < 0) {
              chosen = v.creative_id;
              break;
            }
          }
          if (eligible[i].creative_id !== chosen) eligible.splice(i, 1);
        }
      }
    }

    // Pricing — database-driven rate card (public.ad_rate_card): CPM in
    // cents per placement key, 'default' row as fallback. The impression's
    // cost accrues to the analytics row's spend and the campaign's spent
    // total, which is what the budget filters enforce and the billing
    // writer later charges.
    let spendPerImpression = 0;
    try {
      const rates = await pgQueryStrict<{ cpm_cents: number }>(
        `SELECT cpm_cents FROM public.ad_rate_card
          WHERE active = true AND placement_key IN ($1, 'default')
          ORDER BY (placement_key = $1) DESC LIMIT 1`,
        [placement],
      );
      const cpmCents = rates[0]?.cpm_cents ?? 0;
      spendPerImpression = cpmCents / 100000; // cents/1000 impressions -> dollars per impression
    } catch {
      spendPerImpression = 0;
    }

    // Impression recording — best-effort, never blocks the response.
    for (const row of eligible) {
      pgQueryStrict(
        `INSERT INTO public.ad_analytics
           (campaign_id, creative_id, event_type, placement, impressions, clicks, reach, spend, conversions, viewer_key)
         VALUES ($1, $2, 'impression', $3, 1, 0, 0, $4, 0, $5)`,
        [row.campaign_id, row.creative_id, placement, spendPerImpression, viewerKey],
      ).catch(() => undefined);
      pgQueryStrict(
        `UPDATE public.ad_creatives SET impressions = impressions + 1 WHERE id = $1`,
        [row.creative_id],
      ).catch(() => undefined);
      if (spendPerImpression > 0) {
        pgQueryStrict(
          `UPDATE public.ad_campaigns SET spent = spent + $2 WHERE id = $1`,
          [row.campaign_id, spendPerImpression],
        ).catch(() => undefined);
      }
    }

    return respond({
      placement,
      ads: eligible.map((row) => ({
        creative_id: row.creative_id,
        campaign_id: row.campaign_id,
        campaign_name: row.campaign_name,
        objective: row.objective,
        headline: row.headline,
        body: row.body,
        cta: row.cta,
        image_url: row.image_url,
        link_url: row.link_url,
        click_url: `/api/ads/click/${row.creative_id}`,
      })),
    });
  } catch {
    return respond({ placement, ads: [] }, 503);
  }
}

async function campaignEligible(
  row: {
    campaign_id: string;
    groups: Array<{ placements: string[] | null; targeting: unknown }> | null;
    via_campaign_placement: boolean;
  },
  placement: string,
  viewer: ReturnType<typeof viewerContextFromRequest>,
  viewerKey: string,
): Promise<boolean> {
  const groups = row.groups ?? [];
  let targetingOk: boolean;
  if (groups.length === 0) {
    targetingOk = true; // No groups: the campaign matches everywhere (legacy rule).
  } else {
    const matching = groups.filter(
      (g) =>
        !g.placements ||
        g.placements.includes(placement) ||
        g.placements.includes("all"),
    );
    if (matching.length === 0) {
      // The SQL admitted this campaign only through a bare campaign
      // placement (ad_campaign_placements carries no targeting).
      targetingOk = row.via_campaign_placement;
    } else {
      targetingOk = matching.some((g) =>
        evaluateTargeting(normalizeTargeting(g.targeting), viewer),
      );
    }
  }
  if (!targetingOk) return false;

  const cap = await campaignFrequencyCap(row.campaign_id).catch(() => null);
  if (cap) {
    const seen = await viewerImpressionsInWindow(
      row.campaign_id,
      viewerKey,
      cap.windowHours,
    ).catch(() => 0);
    if (seen >= cap.maxImpressions) return false;
  }
  return true;
}
