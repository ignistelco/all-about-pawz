import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { MASTER_TENANT_ID } from "@/lib/site-tenant";
import { getCurrentUser } from "@/lib/auth/server";
import { ensureDeveloperContext } from "@/lib/devportal-server";
import {
  ensureAdAccount,
  normalizeTargeting,
  orgIdForUser,
  type AdTargeting,
} from "@/lib/ads-server";

export const dynamic = "force-dynamic";

/**
 * /api/ads/campaigns — the Ad Center's campaign API over public.ad_*.
 *
 * Campaigns belong to an organization (the same organizations table the
 * developer portal provisions) and the master tenant. GET lists the
 * signed-in user's organization campaigns with creative counts; POST
 * creates a campaign plus, optionally, one ad group and one creative.
 *
 * BL-5: the POST now writes the group's TARGETING (it was hardcoded
 * '{}'), a frequency cap row (ad_frequency_caps) when one is supplied,
 * the campaign's schedule/delivery fields, and provisions the ad
 * account (ad_accounts) the billing writer charges. A saved audience
 * (body.audience_id) contributes its targeting to the group.
 */

const OBJECTIVES = [
  "brand_awareness",
  "traffic",
  "engagement",
  "lead_generation",
  "app_installs",
  "sales",
] as const;

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const organizationId = await orgIdForUser(user.id);
    if (!organizationId) return NextResponse.json({ campaigns: [] });
    const campaigns = await pgQueryStrict(
      `SELECT c.*,
              (SELECT count(*)::int FROM public.ad_creatives cr WHERE cr.campaign_id = c.id) AS creative_count,
              (SELECT count(*)::int FROM public.ad_groups g WHERE g.campaign_id = c.id) AS group_count
         FROM public.ad_campaigns c
        WHERE c.organization_id = $1
        ORDER BY c.created_at DESC
        LIMIT 100`,
      [organizationId],
    );
    return NextResponse.json({ campaigns });
  } catch {
    return NextResponse.json({ error: "campaigns_unavailable" }, { status: 503 });
  }
}

/** Placements are real inventory: only keys present (and active) in
 *  ad_placements, plus the 'all' wildcard, may be written to a group. */
async function validPlacements(input: unknown): Promise<string[] | null> {
  if (!Array.isArray(input)) return null;
  const wanted = [...new Set(input.map((p) => String(p).trim()).filter(Boolean))];
  if (!wanted.length) return null;
  const rows = await pgQueryStrict<{ key: string }>(
    `SELECT key FROM public.ad_placements WHERE active = true`,
  );
  const known = new Set(rows.map((r) => r.key));
  known.add("all");
  const ok = wanted.filter((p) => known.has(p));
  return ok.length ? ok : null;
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const name = String(body.name ?? "").trim();
  const objective = String(body.objective ?? "traffic");
  if (!name) {
    return NextResponse.json({ error: "name_required" }, { status: 400 });
  }
  if (!OBJECTIVES.includes(objective as (typeof OBJECTIVES)[number])) {
    return NextResponse.json({ error: "invalid_objective" }, { status: 400 });
  }
  try {
    // Provision (or fetch) the user's organization — shared with the
    // developer portal, since organizations is the platform account object.
    const ctx = await ensureDeveloperContext(user);
    const status = body.status === "active" ? "active" : "draft";
    const specialCategory =
      body.special_category != null && String(body.special_category) !== "None"
        ? String(body.special_category)
        : null;
    const campaignRows = await pgQueryStrict<{ id: string }>(
      `INSERT INTO public.ad_campaigns
         (organization_id, tenant_id, name, objective, delivery_goal, status, daily_budget, lifetime_budget,
          special_category, special_category_declaration, special_category_declared_at,
          start_date, end_date, delivery_type, cbo, split_test, brand_suitability,
          budget_strategy, budget_tier_id, delivery_schedule)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9,
               CASE WHEN $9 IS NULL THEN NULL ELSE 'declared' END,
               CASE WHEN $9 IS NULL THEN NULL ELSE now() END,
               $10, $11, $12, $13, $14, $15, $16, $17, $18::jsonb)
       RETURNING id`,
      [
        ctx.organizationId,
        ctx.tenantId ?? MASTER_TENANT_ID,
        name,
        objective,
        String(body.delivery_goal ?? "traffic"),
        status,
        body.daily_budget != null ? Number(body.daily_budget) : null,
        body.lifetime_budget != null ? Number(body.lifetime_budget) : null,
        specialCategory,
        body.start_date != null ? String(body.start_date) : null,
        body.end_date != null ? String(body.end_date) : null,
        body.delivery_type != null ? String(body.delivery_type) : null,
        body.cbo === true,
        body.split_test === true,
        body.brand_suitability != null ? String(body.brand_suitability) : null,
        body.budget_strategy != null ? String(body.budget_strategy) : null,
        body.budget_tier_id != null ? String(body.budget_tier_id) : null,
        body.delivery_schedule != null ? JSON.stringify(body.delivery_schedule) : null,
      ],
    );
    const campaignId = campaignRows[0].id;

    // The ad account is provisioned with the campaign — it is the row
    // billing writes payment methods and transactions against (K1/AB1).
    await ensureAdAccount(
      ctx.organizationId,
      ctx.tenantId ?? MASTER_TENANT_ID,
      ctx.organizationName,
    );

    // Targeting: the request's targeting object, enriched by a saved
    // audience's targeting when audience_id names one of the org's own
    // ad_audiences rows.
    let targeting: AdTargeting = normalizeTargeting(body.targeting);
    const audienceId =
      body.audience_id != null && String(body.audience_id).trim()
        ? String(body.audience_id).trim()
        : null;
    if (audienceId) {
      const aud = await pgQueryStrict<{ targeting: unknown; criteria: unknown }>(
        `SELECT targeting, criteria FROM public.ad_audiences
          WHERE id = $1 AND organization_id = $2 LIMIT 1`,
        [audienceId, ctx.organizationId],
      );
      if (aud[0]) {
        const fromAudience = normalizeTargeting(aud[0].targeting ?? aud[0].criteria);
        targeting = {
          ...fromAudience,
          ...targeting,
          audience_ids: [
            ...new Set([...(fromAudience.audience_ids ?? []), audienceId]),
          ],
        };
      }
    }

    const placements = await validPlacements(body.placements);
    const groupName =
      body.group_name != null && String(body.group_name).trim()
        ? String(body.group_name).trim()
        : null;
    const hasTargeting = Object.keys(targeting).length > 0;
    if (groupName || placements || hasTargeting) {
      await pgQueryStrict(
        `INSERT INTO public.ad_groups (campaign_id, name, placements, targeting, status)
         VALUES ($1, $2, $3, $4::jsonb, 'active')`,
        [
          campaignId,
          groupName ?? `${name} — Group 1`,
          placements,
          JSON.stringify(targeting),
        ],
      );
    }

    // Frequency cap (Y14/U16): a real ad_frequency_caps row serve counts
    // this viewer against.
    const fc = body.frequency_cap as Record<string, unknown> | undefined;
    const capMax = Number(fc?.max_impressions ?? NaN);
    if (Number.isFinite(capMax) && capMax > 0) {
      const capWindow = Number(fc?.window_hours ?? 24);
      await pgQueryStrict(
        `INSERT INTO public.ad_frequency_caps (campaign_id, max_impressions, window_hours, scope)
         VALUES ($1, $2, $3, 'user')`,
        [
          campaignId,
          Math.floor(capMax),
          Number.isFinite(capWindow) && capWindow > 0 ? Math.floor(capWindow) : 24,
        ],
      );
    }

    let creative: Record<string, unknown> | null = null;
    const c = body.creative as Record<string, unknown> | undefined;
    if (c && typeof c === "object") {
      const linkUrl = String(c.link_url ?? c.destination_url ?? "/shop");
      const creativeRows = await pgQueryStrict(
        `INSERT INTO public.ad_creatives
           (campaign_id, headline, body, cta, image_url, companion_image, audio_url, link_url, destination_url, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, 'active')
         RETURNING *`,
        [
          campaignId,
          c.headline != null ? String(c.headline) : null,
          c.body != null ? String(c.body) : null,
          String(c.cta ?? "Learn more"),
          c.image_url != null ? String(c.image_url) : null,
          c.companion_image != null ? String(c.companion_image) : null,
          c.audio_url != null ? String(c.audio_url) : null,
          linkUrl,
        ],
      );
      creative = creativeRows[0] ?? null;
    }

    return NextResponse.json({ campaign_id: campaignId, creative });
  } catch {
    return NextResponse.json({ error: "campaign_create_unavailable" }, { status: 503 });
  }
}
