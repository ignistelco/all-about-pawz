import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { getCurrentUser } from "@/lib/auth/server";
import { ensureDeveloperContext } from "@/lib/devportal-server";
import { ensureAdAccount } from "@/lib/ads-server";
import { MASTER_TENANT_ID } from "@/lib/site-tenant";

export const dynamic = "force-dynamic";

/**
 * /api/ads/rebates — the rebate offer system (ad_rebates, Y11). The
 * table existed live with zero code references; the create-flow rebate
 * step rendered a fabricated template. Rebates belong to the ad
 * account, optionally scoped to one of its campaigns; the billing desk
 * reads the same rows (billing/rebates renders this API). Status is the
 * lifecycle the advertiser controls here: draft → active → paused/ended.
 */
async function accountFor(user: Parameters<typeof ensureDeveloperContext>[0]) {
  const ctx = await ensureDeveloperContext(user);
  const account = await ensureAdAccount(
    ctx.organizationId,
    ctx.tenantId ?? MASTER_TENANT_ID,
    ctx.organizationName,
  );
  return { ctx, account };
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const { account } = await accountFor(user);
    const rebates = await pgQueryStrict(
      `SELECT r.id, r.account_id, r.campaign_id, r.name, r.rebate_type, r.amount,
              r.percent, r.conditions, r.status, r.starts_at, r.ends_at,
              r.created_at, r.updated_at, c.name AS campaign_name
         FROM public.ad_rebates r
         LEFT JOIN public.ad_campaigns c ON c.id = r.campaign_id
        WHERE r.account_id = $1
        ORDER BY r.created_at DESC
        LIMIT 100`,
      [account.id],
    );
    return NextResponse.json({ rebates });
  } catch {
    return NextResponse.json({ error: "rebates_unavailable" }, { status: 503 });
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
  const name = String(body.name ?? "").trim();
  const rebateType = String(body.rebate_type ?? "percent_off");
  const percent = body.percent == null ? null : Number(body.percent);
  const amount = body.amount == null ? null : Number(body.amount);
  if (!name) return NextResponse.json({ error: "name_required" }, { status: 400 });
  if (!["percent_off", "fixed_credit", "bonus_impressions"].includes(rebateType))
    return NextResponse.json({ error: "invalid_rebate_type" }, { status: 400 });
  if (rebateType === "percent_off" && !(percent && percent > 0 && percent <= 100))
    return NextResponse.json({ error: "percent_required" }, { status: 400 });
  if (rebateType !== "percent_off" && !(amount && amount > 0))
    return NextResponse.json({ error: "amount_required" }, { status: 400 });
  try {
    const { ctx, account } = await accountFor(user);
    let campaignId: string | null = null;
    if (body.campaign_id) {
      const owned = await pgQueryStrict<{ id: string }>(
        `SELECT id FROM public.ad_campaigns WHERE id = $1 AND organization_id = $2`,
        [String(body.campaign_id), ctx.organizationId],
      );
      if (!owned[0]) return NextResponse.json({ error: "campaign_not_found" }, { status: 404 });
      campaignId = owned[0].id;
    }
    const rows = await pgQueryStrict(
      `INSERT INTO public.ad_rebates
         (account_id, campaign_id, name, rebate_type, amount, percent, conditions, status, starts_at, ends_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 'draft', $8, $9)
       RETURNING id, account_id, campaign_id, name, rebate_type, amount, percent, conditions, status, starts_at, ends_at, created_at, updated_at`,
      [
        account.id,
        campaignId,
        name,
        rebateType,
        amount,
        percent,
        JSON.stringify(body.conditions ?? {}),
        body.starts_at ? String(body.starts_at) : null,
        body.ends_at ? String(body.ends_at) : null,
      ],
    );
    return NextResponse.json({ rebate: rows[0] });
  } catch {
    return NextResponse.json({ error: "rebate_create_unavailable" }, { status: 503 });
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
  const status = String(body.status ?? "");
  if (!id || !["draft", "active", "paused", "ended"].includes(status))
    return NextResponse.json({ error: "invalid_status" }, { status: 400 });
  try {
    const { account } = await accountFor(user);
    const rows = await pgQueryStrict(
      `UPDATE public.ad_rebates SET status = $3, updated_at = now()
        WHERE id = $1 AND account_id = $2
        RETURNING id, status`,
      [id, account.id, status],
    );
    if (!rows[0]) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json({ rebate: rows[0] });
  } catch {
    return NextResponse.json({ error: "rebate_update_unavailable" }, { status: 503 });
  }
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id_required" }, { status: 400 });
  try {
    const { account } = await accountFor(user);
    const rows = await pgQueryStrict(
      `DELETE FROM public.ad_rebates WHERE id = $1 AND account_id = $2 RETURNING id`,
      [id, account.id],
    );
    if (!rows[0]) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json({ deleted: true });
  } catch {
    return NextResponse.json({ error: "rebate_delete_unavailable" }, { status: 503 });
  }
}
