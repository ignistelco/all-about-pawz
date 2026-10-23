import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { getCurrentUser } from "@/lib/auth/server";
import { normalizeTargeting, orgIdForUser } from "@/lib/ads-server";

export const dynamic = "force-dynamic";

/**
 * /api/ads/groups — ad groups (ad_groups, Y12). The campaigns API
 * creates the primary group at campaign creation and PATCHes it
 * through the campaign route, but no surface could list, add, or edit
 * groups themselves: the ad-group pages rendered mock cards. This is
 * the group-level store the Ads Manager reads. Serve reads the same
 * rows (placements + targeting per group).
 *
 * GET ?campaign_id= scopes to one campaign; without it, all the org's
 * groups with their campaign names.
 */
async function ownsCampaign(userId: string, campaignId: string) {
  const organizationId = await orgIdForUser(userId);
  if (!organizationId) return false;
  const rows = await pgQueryStrict<{ id: string }>(
    `SELECT id FROM public.ad_campaigns WHERE id = $1 AND organization_id = $2`,
    [campaignId, organizationId],
  );
  return rows.length > 0;
}

const SELECT =
  "g.id, g.campaign_id, g.name, g.budget, g.placements, g.targeting, g.delivery_type, g.frequency_capping, g.status, g.created_at, g.updated_at, c.name AS campaign_name";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const campaignId = new URL(req.url).searchParams.get("campaign_id");
  try {
    const organizationId = await orgIdForUser(user.id);
    if (!organizationId) return NextResponse.json({ groups: [] });
    const groups = campaignId
      ? await pgQueryStrict(
          `SELECT ${SELECT} FROM public.ad_groups g
             JOIN public.ad_campaigns c ON c.id = g.campaign_id
            WHERE g.campaign_id = $1 AND c.organization_id = $2
            ORDER BY g.created_at ASC LIMIT 200`,
          [campaignId, organizationId],
        )
      : await pgQueryStrict(
          `SELECT ${SELECT} FROM public.ad_groups g
             JOIN public.ad_campaigns c ON c.id = g.campaign_id
            WHERE c.organization_id = $1
            ORDER BY g.created_at DESC LIMIT 200`,
          [organizationId],
        );
    return NextResponse.json({ groups });
  } catch {
    return NextResponse.json({ error: "groups_unavailable" }, { status: 503 });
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
  const name = String(body.name ?? "").trim();
  if (!campaignId || !name)
    return NextResponse.json({ error: "campaign_and_name_required" }, { status: 400 });
  try {
    if (!(await ownsCampaign(user.id, campaignId)))
      return NextResponse.json({ error: "campaign_not_found" }, { status: 404 });
    const placements = Array.isArray(body.placements)
      ? body.placements.map((p) => String(p))
      : null;
    if (placements) {
      const valid = await pgQueryStrict<{ key: string }>(
        `SELECT key FROM public.ad_placements WHERE active = true AND key = ANY($1)`,
        [placements.filter((p) => p !== "all")],
      );
      const validKeys = new Set(valid.map((v) => v.key));
      if (placements.some((p) => p !== "all" && !validKeys.has(p)))
        return NextResponse.json({ error: "unknown_placement_key" }, { status: 400 });
    }
    const rows = await pgQueryStrict(
      `INSERT INTO public.ad_groups
         (campaign_id, name, budget, placements, targeting, delivery_type, frequency_capping, status)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7::jsonb, 'active')
       RETURNING id, campaign_id, name, budget, placements, targeting, delivery_type, frequency_capping, status, created_at, updated_at`,
      [
        campaignId,
        name,
        body.budget == null ? null : Number(body.budget),
        placements,
        JSON.stringify(normalizeTargeting(body.targeting)),
        body.delivery_type ? String(body.delivery_type) : null,
        body.frequency_capping ? JSON.stringify(body.frequency_capping) : null,
      ],
    );
    return NextResponse.json({ group: rows[0] });
  } catch {
    return NextResponse.json({ error: "group_create_unavailable" }, { status: 503 });
  }
}

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const id = String(body.id ?? "");
  if (!id) return NextResponse.json({ error: "id_required" }, { status: 400 });
  const sets: string[] = [];
  const values: unknown[] = [];
  const set = (col: string, val: unknown, json = false) => {
    values.push(json ? JSON.stringify(val ?? {}) : val);
    sets.push(`${col} = $${values.length}${json ? "::jsonb" : ""}`);
  };
  if (body.name !== undefined) set("name", String(body.name));
  if (body.budget !== undefined) set("budget", body.budget === null ? null : Number(body.budget));
  if (body.placements !== undefined)
    set("placements", Array.isArray(body.placements) ? body.placements.map((p) => String(p)) : null);
  if (body.targeting !== undefined) set("targeting", normalizeTargeting(body.targeting), true);
  if (body.delivery_type !== undefined)
    set("delivery_type", body.delivery_type === null ? null : String(body.delivery_type));
  if (body.frequency_capping !== undefined)
    set("frequency_capping", body.frequency_capping, true);
  if (body.status !== undefined) {
    const status = String(body.status);
    if (!["active", "paused", "archived"].includes(status))
      return NextResponse.json({ error: "invalid_status" }, { status: 400 });
    set("status", status);
  }
  if (!sets.length) return NextResponse.json({ error: "nothing_to_update" }, { status: 400 });
  try {
    const organizationId = await orgIdForUser(user.id);
    if (!organizationId) return NextResponse.json({ error: "not_found" }, { status: 404 });
    values.push(id, organizationId);
    const rows = await pgQueryStrict(
      `UPDATE public.ad_groups g SET ${sets.join(", ")}, updated_at = now()
         FROM public.ad_campaigns c
        WHERE g.id = $${values.length - 1} AND g.campaign_id = c.id AND c.organization_id = $${values.length}
        RETURNING g.id, g.campaign_id, g.name, g.budget, g.placements, g.targeting, g.delivery_type, g.frequency_capping, g.status, g.created_at, g.updated_at`,
      values,
    );
    if (!rows[0]) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json({ group: rows[0] });
  } catch {
    return NextResponse.json({ error: "group_update_unavailable" }, { status: 503 });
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
    const rows = await pgQueryStrict(
      `DELETE FROM public.ad_groups g
        USING public.ad_campaigns c
        WHERE g.id = $1 AND g.campaign_id = c.id AND c.organization_id = $2
        RETURNING g.id`,
      [id, organizationId],
    );
    if (!rows[0]) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json({ deleted: true });
  } catch {
    return NextResponse.json({ error: "group_delete_unavailable" }, { status: 503 });
  }
}
