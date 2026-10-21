import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { MASTER_TENANT_ID } from "@/lib/site-tenant";
import { getCurrentUser } from "@/lib/auth/server";
import { ensureDeveloperContext } from "@/lib/devportal-server";

export const dynamic = "force-dynamic";

/**
 * /api/ads/campaigns — the Ad Center's campaign API over public.ad_*.
 *
 * Campaigns belong to an organization (the same organizations table the
 * developer portal provisions) and the master tenant. GET lists the
 * signed-in user's organization campaigns with creative counts; POST
 * creates a campaign (status 'draft') plus, optionally, one ad group
 * (placements) and one creative.
 */

const OBJECTIVES = [
  "brand_awareness",
  "traffic",
  "engagement",
  "lead_generation",
  "app_installs",
  "sales",
] as const;

async function orgIdForUser(userId: string): Promise<string | null> {
  const rows = await pgQueryStrict<{ organization_id: string | null }>(
    `SELECT organization_id FROM public.developer_profiles WHERE user_id = $1 LIMIT 1`,
    [userId],
  );
  return rows[0]?.organization_id ?? null;
}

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
          special_category, special_category_declaration, special_category_declared_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9,
               CASE WHEN $9 IS NULL THEN NULL ELSE 'declared' END,
               CASE WHEN $9 IS NULL THEN NULL ELSE now() END)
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
      ],
    );
    const campaignId = campaignRows[0].id;

    const placements = Array.isArray(body.placements)
      ? body.placements.map(String)
      : null;
    const groupName =
      body.group_name != null && String(body.group_name).trim()
        ? String(body.group_name).trim()
        : null;
    if (groupName || (placements && placements.length)) {
      await pgQueryStrict(
        `INSERT INTO public.ad_groups (campaign_id, name, placements, targeting, status)
         VALUES ($1, $2, $3, '{}'::jsonb, 'active')`,
        [campaignId, groupName ?? `${name} — Group 1`, placements],
      );
    }

    let creative: Record<string, unknown> | null = null;
    const c = body.creative as Record<string, unknown> | undefined;
    if (c && typeof c === "object") {
      const linkUrl = String(c.link_url ?? c.destination_url ?? "/shop");
      const creativeRows = await pgQueryStrict(
        `INSERT INTO public.ad_creatives
           (campaign_id, headline, body, cta, image_url, link_url, destination_url, status)
         VALUES ($1, $2, $3, $4, $5, $6, $6, 'active')
         RETURNING *`,
        [
          campaignId,
          c.headline != null ? String(c.headline) : null,
          c.body != null ? String(c.body) : null,
          String(c.cta ?? "Learn more"),
          c.image_url != null ? String(c.image_url) : null,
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
