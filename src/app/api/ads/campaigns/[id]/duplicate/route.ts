import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { getCurrentUser } from "@/lib/auth/server";
import { orgIdForUser } from "@/lib/ads-server";

export const dynamic = "force-dynamic";

/**
 * POST /api/ads/campaigns/[id]/duplicate — copy a campaign (with its
 * groups, creatives, and frequency caps) as a fresh DRAFT with spend
 * and counters reset. Org-scoped like every campaign verb: an id from
 * another organization is not_found, never a copy of someone else's
 * campaign.
 */
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  try {
    const organizationId = await orgIdForUser(user.id);
    if (!organizationId) return NextResponse.json({ error: "not_found" }, { status: 404 });
    const src = await pgQueryStrict<Record<string, unknown>>(
      `SELECT * FROM public.ad_campaigns WHERE id = $1 AND organization_id = $2 LIMIT 1`,
      [id, organizationId],
    );
    const campaign = src[0];
    if (!campaign) return NextResponse.json({ error: "not_found" }, { status: 404 });

    const copy = await pgQueryStrict<{ id: string }>(
      `INSERT INTO public.ad_campaigns
         (organization_id, tenant_id, name, objective, delivery_goal, status,
          budget_strategy, daily_budget, lifetime_budget, spent, split_test, cbo,
          special_category, special_category_declaration, special_category_declared_at,
          start_date, end_date, delivery_type)
       VALUES ($1, $2, $3, $4, $5, 'draft', $6, $7, $8, 0, $9, $10, $11, $12, $13, $14, $15, $16)
       RETURNING id`,
      [
        campaign.organization_id, campaign.tenant_id,
        `${campaign.name} (copy)`, campaign.objective, campaign.delivery_goal,
        campaign.budget_strategy, campaign.daily_budget, campaign.lifetime_budget,
        campaign.split_test, campaign.cbo, campaign.special_category,
        campaign.special_category_declaration, campaign.special_category_declared_at,
        campaign.start_date, campaign.end_date, campaign.delivery_type,
      ],
    );
    const newId = copy[0].id;

    await pgQueryStrict(
      `INSERT INTO public.ad_groups (campaign_id, name, budget, placements, targeting, delivery_type, frequency_capping, status)
       SELECT $2, name, budget, placements, targeting, delivery_type, frequency_capping, status
         FROM public.ad_groups WHERE campaign_id = $1`,
      [id, newId],
    );
    await pgQueryStrict(
      `INSERT INTO public.ad_creatives
         (campaign_id, audio_url, companion_image, logo, headline, body, image_url,
          link_url, cta, destination_url, status, impressions, clicks)
       SELECT $2, audio_url, companion_image, logo, headline, body, image_url,
              link_url, cta, destination_url, status, 0, 0
         FROM public.ad_creatives WHERE campaign_id = $1`,
      [id, newId],
    );
    await pgQueryStrict(
      `INSERT INTO public.ad_frequency_caps (campaign_id, group_id, max_impressions, window_hours, scope)
       SELECT $2, NULL, max_impressions, window_hours, scope
         FROM public.ad_frequency_caps WHERE campaign_id = $1 AND group_id IS NULL`,
      [id, newId],
    );
    return NextResponse.json({ campaign_id: newId });
  } catch {
    return NextResponse.json({ error: "duplicate_unavailable" }, { status: 503 });
  }
}
