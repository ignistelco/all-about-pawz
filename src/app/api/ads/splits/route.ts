import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { getCurrentUser } from "@/lib/auth/server";
import { orgIdForUser } from "@/lib/ads-server";

export const dynamic = "force-dynamic";

/**
 * /api/ads/splits — split testing (ad_campaign_splits, Y4). The table
 * existed live with zero code references: the create wizard's split-test
 * toggle set campaigns.split_test and nothing ever created variants or
 * evaluated them. This route is the variant store; serve reads the same
 * rows and assigns each viewer a variant deterministically (weighted by
 * these rows), so per-creative analytics measure the test.
 *
 * GET ?campaign_id=: the campaign's variants + per-variant delivery
 *   (impressions/clicks from ad_analytics by creative).
 * POST { campaign_id, variants: [{ variant, weight, creative_id }] }:
 *   replace the campaign's variant set (weights are relative).
 * DELETE ?id=: remove one variant.
 */
async function ownCampaign(userId: string, campaignId: string) {
  const organizationId = await orgIdForUser(userId);
  if (!organizationId) return null;
  const rows = await pgQueryStrict<{ id: string }>(
    `SELECT id FROM public.ad_campaigns WHERE id = $1 AND organization_id = $2`,
    [campaignId, organizationId],
  );
  return rows[0] ? organizationId : null;
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const campaignId = new URL(req.url).searchParams.get("campaign_id");
  if (!campaignId) return NextResponse.json({ error: "campaign_id_required" }, { status: 400 });
  try {
    if (!(await ownCampaign(user.id, campaignId)))
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    const splits = await pgQueryStrict(
      `SELECT s.id, s.campaign_id, s.variant, s.weight, s.creative_id, s.created_at,
              c.headline AS creative_headline,
              COALESCE(a.impressions, 0) AS impressions,
              COALESCE(a.clicks, 0) AS clicks,
              COALESCE(a.conversions, 0) AS conversions
         FROM public.ad_campaign_splits s
         LEFT JOIN public.ad_creatives c ON c.id = s.creative_id
         LEFT JOIN (
           SELECT creative_id,
                  sum(impressions)::int AS impressions,
                  sum(clicks)::int AS clicks,
                  sum(conversions)::int AS conversions
             FROM public.ad_analytics
            WHERE event_type = 'impression'
            GROUP BY creative_id
         ) a ON a.creative_id = s.creative_id
        WHERE s.campaign_id = $1
        ORDER BY s.variant`,
      [campaignId],
    );
    return NextResponse.json({ splits });
  } catch {
    return NextResponse.json({ error: "splits_unavailable" }, { status: 503 });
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
  const variants = Array.isArray(body.variants) ? body.variants : [];
  if (!campaignId || variants.length < 2)
    return NextResponse.json({ error: "two_variants_required" }, { status: 400 });
  try {
    if (!(await ownCampaign(user.id, campaignId)))
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    // Variants must reference creatives of this campaign.
    const creatives = await pgQueryStrict<{ id: string }>(
      `SELECT id FROM public.ad_creatives WHERE campaign_id = $1`,
      [campaignId],
    );
    const owned = new Set(creatives.map((c) => c.id));
    const clean = variants
      .map((v) => {
        const r = (v ?? {}) as Record<string, unknown>;
        return {
          variant: String(r.variant ?? "").trim().slice(0, 40),
          weight: Math.max(1, Math.min(100, Number(r.weight) || 50)),
          creative_id: String(r.creative_id ?? ""),
        };
      })
      .filter((v) => v.variant && owned.has(v.creative_id));
    if (clean.length < 2)
      return NextResponse.json({ error: "variants_must_use_campaign_creatives" }, { status: 400 });
    await pgQueryStrict(`DELETE FROM public.ad_campaign_splits WHERE campaign_id = $1`, [campaignId]);
    for (const v of clean) {
      await pgQueryStrict(
        `INSERT INTO public.ad_campaign_splits (campaign_id, variant, weight, creative_id)
         VALUES ($1, $2, $3, $4)`,
        [campaignId, v.variant, v.weight, v.creative_id],
      );
    }
    await pgQueryStrict(
      `UPDATE public.ad_campaigns SET split_test = true, updated_at = now() WHERE id = $1`,
      [campaignId],
    );
    return NextResponse.json({ saved: clean.length });
  } catch {
    return NextResponse.json({ error: "split_save_unavailable" }, { status: 503 });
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
    const rows = await pgQueryStrict<{ campaign_id: string }>(
      `DELETE FROM public.ad_campaign_splits s
        USING public.ad_campaigns c
        WHERE s.id = $1 AND s.campaign_id = c.id AND c.organization_id = $2
        RETURNING s.campaign_id`,
      [id, organizationId],
    );
    if (!rows[0]) return NextResponse.json({ error: "not_found" }, { status: 404 });
    const left = await pgQueryStrict<{ n: number }>(
      `SELECT count(*)::int AS n FROM public.ad_campaign_splits WHERE campaign_id = $1`,
      [rows[0].campaign_id],
    );
    if ((left[0]?.n ?? 0) < 2) {
      await pgQueryStrict(
        `UPDATE public.ad_campaigns SET split_test = false, updated_at = now() WHERE id = $1`,
        [rows[0].campaign_id],
      );
    }
    return NextResponse.json({ deleted: true });
  } catch {
    return NextResponse.json({ error: "split_delete_unavailable" }, { status: 503 });
  }
}
