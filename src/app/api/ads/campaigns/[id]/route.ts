import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { getCurrentUser } from "@/lib/auth/server";
import { normalizeTargeting, orgIdForUser } from "@/lib/ads-server";

export const dynamic = "force-dynamic";

/**
 * /api/ads/campaigns/[id] — campaign read-back + lifecycle (B11.2 item 2,
 * leaf Y2). Before BL-5 a created campaign was invisible in the portal
 * and could never be edited, paused, resumed, or deleted: the API had
 * no PATCH/DELETE and no page called GET. All three verbs are scoped to
 * the signed-in user's organization — a campaign id from another
 * organization reads as not_found, never as data.
 *
 * PATCH accepts campaign fields (name, objective, delivery_goal,
 * status, daily_budget, lifetime_budget, start_date, end_date,
 * delivery_type, cbo, special_category) and, for the campaign's primary
 * ad group, `placements`, `targeting`, and `frequency_cap`
 * ({ max_impressions, window_hours } — or null to clear the cap).
 * Status moves within the ad_campaign_status enum
 * (draft/active/paused/completed): pause and resume are status PATCHes.
 */

const STATUSES = ["draft", "active", "paused", "completed"] as const;
const OBJECTIVES = [
  "brand_awareness", "traffic", "engagement",
  "lead_generation", "app_installs", "sales",
] as const;

async function loadOwnedCampaign(userId: string, id: string) {
  const organizationId = await orgIdForUser(userId);
  if (!organizationId) return { organizationId: null, campaign: null };
  const rows = await pgQueryStrict(
    `SELECT * FROM public.ad_campaigns WHERE id = $1 AND organization_id = $2 LIMIT 1`,
    [id, organizationId],
  );
  return { organizationId, campaign: rows[0] ?? null };
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  try {
    const { campaign } = await loadOwnedCampaign(user.id, id);
    if (!campaign) return NextResponse.json({ error: "not_found" }, { status: 404 });
    const [groups, creatives, caps, metrics] = await Promise.all([
      pgQueryStrict(
        `SELECT * FROM public.ad_groups WHERE campaign_id = $1 ORDER BY created_at ASC`,
        [id],
      ),
      pgQueryStrict(
        `SELECT * FROM public.ad_creatives WHERE campaign_id = $1 ORDER BY created_at ASC`,
        [id],
      ),
      pgQueryStrict(
        `SELECT * FROM public.ad_frequency_caps WHERE campaign_id = $1 ORDER BY created_at ASC`,
        [id],
      ),
      pgQueryStrict(
        `SELECT COALESCE(SUM(impressions),0)::int AS impressions,
                COALESCE(SUM(clicks),0)::int AS clicks,
                COALESCE(SUM(conversions),0)::int AS conversions,
                COALESCE(SUM(spend),0)::float AS spend,
                (SELECT count(*)::int FROM public.ad_leads l WHERE l.campaign_id = $1) AS leads
           FROM public.ad_analytics WHERE campaign_id = $1`,
        [id],
      ),
    ]);
    return NextResponse.json({
      campaign,
      groups,
      creatives,
      frequency_caps: caps,
      metrics: metrics[0] ?? { impressions: 0, clicks: 0, conversions: 0, spend: 0, leads: 0 },
    });
  } catch {
    return NextResponse.json({ error: "campaign_unavailable" }, { status: 503 });
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  if (body.status !== undefined && !STATUSES.includes(body.status as (typeof STATUSES)[number])) {
    return NextResponse.json({ error: "invalid_status" }, { status: 400 });
  }
  if (
    body.objective !== undefined &&
    !OBJECTIVES.includes(body.objective as (typeof OBJECTIVES)[number])
  ) {
    return NextResponse.json({ error: "invalid_objective" }, { status: 400 });
  }
  try {
    const { campaign } = await loadOwnedCampaign(user.id, id);
    if (!campaign) return NextResponse.json({ error: "not_found" }, { status: 404 });

    const sets: string[] = [];
    const values: unknown[] = [];
    const set = (column: string, value: unknown) => {
      values.push(value);
      sets.push(`${column} = $${values.length}`);
    };
    if (body.name !== undefined) set("name", String(body.name).trim() || campaign.name);
    if (body.objective !== undefined) set("objective", String(body.objective));
    if (body.delivery_goal !== undefined) set("delivery_goal", String(body.delivery_goal));
    if (body.status !== undefined) set("status", String(body.status));
    if (body.daily_budget !== undefined)
      set("daily_budget", body.daily_budget === null ? null : Number(body.daily_budget));
    if (body.lifetime_budget !== undefined)
      set("lifetime_budget", body.lifetime_budget === null ? null : Number(body.lifetime_budget));
    if (body.start_date !== undefined)
      set("start_date", body.start_date === null ? null : String(body.start_date));
    if (body.end_date !== undefined)
      set("end_date", body.end_date === null ? null : String(body.end_date));
    if (body.delivery_type !== undefined)
      set("delivery_type", body.delivery_type === null ? null : String(body.delivery_type));
    if (body.cbo !== undefined) set("cbo", body.cbo === true);
    if (body.split_test !== undefined) set("split_test", body.split_test === true);
    // Budget strategy (Y6) + tier + delivery schedule: the columns
    // existed and the create wizard collected a strategy, but neither
    // POST nor PATCH ever wrote them.
    if (body.budget_strategy !== undefined)
      set("budget_strategy", body.budget_strategy === null ? null : String(body.budget_strategy));
    if (body.budget_tier_id !== undefined)
      set("budget_tier_id", body.budget_tier_id === null ? null : String(body.budget_tier_id));
    if (body.delivery_schedule !== undefined)
      set(
        "delivery_schedule",
        body.delivery_schedule === null ? null : JSON.stringify(body.delivery_schedule),
      );
    if (body.brand_suitability !== undefined)
      set("brand_suitability", body.brand_suitability === null ? null : String(body.brand_suitability));
    if (body.special_category !== undefined) {
      const sc =
        body.special_category === null || String(body.special_category) === "None"
          ? null
          : String(body.special_category);
      set("special_category", sc);
      set("special_category_declaration", sc ? "declared" : null);
    }
    if (sets.length) {
      values.push(id);
      await pgQueryStrict(
        `UPDATE public.ad_campaigns SET ${sets.join(", ")}, updated_at = now() WHERE id = $${values.length}`,
        values,
      );
    }

    // Primary-group updates: placements / targeting / frequency cap.
    const wantsGroup =
      body.placements !== undefined ||
      body.targeting !== undefined ||
      body.frequency_cap !== undefined;
    if (wantsGroup) {
      const groups = await pgQueryStrict<{ id: string }>(
        `SELECT id FROM public.ad_groups WHERE campaign_id = $1 ORDER BY created_at ASC LIMIT 1`,
        [id],
      );
      let groupId = groups[0]?.id;
      if (!groupId) {
        const created = await pgQueryStrict<{ id: string }>(
          `INSERT INTO public.ad_groups (campaign_id, name, placements, targeting, status)
           VALUES ($1, $2, NULL, '{}'::jsonb, 'active') RETURNING id`,
          [id, `${campaign.name} — Group 1`],
        );
        groupId = created[0].id;
      }
      if (body.placements !== undefined) {
        const placements = Array.isArray(body.placements)
          ? body.placements.map(String)
          : null;
        await pgQueryStrict(
          `UPDATE public.ad_groups SET placements = $2, updated_at = now() WHERE id = $1`,
          [groupId, placements],
        );
      }
      if (body.targeting !== undefined) {
        await pgQueryStrict(
          `UPDATE public.ad_groups SET targeting = $2::jsonb, updated_at = now() WHERE id = $1`,
          [groupId, JSON.stringify(normalizeTargeting(body.targeting))],
        );
      }
      if (body.frequency_cap !== undefined) {
        await pgQueryStrict(
          `DELETE FROM public.ad_frequency_caps WHERE campaign_id = $1 AND group_id IS NULL AND scope = 'user'`,
          [id],
        );
        const fc = body.frequency_cap as Record<string, unknown> | null;
        const max = Number(fc?.max_impressions ?? NaN);
        if (fc && Number.isFinite(max) && max > 0) {
          const win = Number(fc?.window_hours ?? 24);
          await pgQueryStrict(
            `INSERT INTO public.ad_frequency_caps (campaign_id, max_impressions, window_hours, scope)
             VALUES ($1, $2, $3, 'user')`,
            [id, Math.floor(max), Number.isFinite(win) && win > 0 ? Math.floor(win) : 24],
          );
        }
      }
    }

    const { campaign: updated } = await loadOwnedCampaign(user.id, id);
    return NextResponse.json({ campaign: updated });
  } catch {
    return NextResponse.json({ error: "campaign_update_unavailable" }, { status: 503 });
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  try {
    const { campaign } = await loadOwnedCampaign(user.id, id);
    if (!campaign) return NextResponse.json({ error: "not_found" }, { status: 404 });
    // Children (groups, creatives, analytics, leads, caps, campaign
    // placements) cascade on campaign delete; transactions keep their
    // rows with campaign_id set null — the billing ledger survives.
    await pgQueryStrict(`DELETE FROM public.ad_campaigns WHERE id = $1`, [id]);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "campaign_delete_unavailable" }, { status: 503 });
  }
}
