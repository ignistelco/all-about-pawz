import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { MASTER_TENANT_ID } from "@/lib/site-tenant";
import { getCurrentUser } from "@/lib/auth/server";
import { ensureDeveloperContext } from "@/lib/devportal-server";
import {
  ensureAdAccount,
  orgIdForUser,
  unbilledByCampaign,
  type AdAccount,
} from "@/lib/ads-server";

export const dynamic = "force-dynamic";

/**
 * /api/ads/account — the ad account itself (AB1). ad_accounts was
 * referenced in zero source files and no account read/write API
 * existed; identity keyed off the developer-portal organization alone.
 *
 * GET: the org + its ad account (provisioned on first read, so the
 *      account surface always has the real row) + a billing summary
 *      (default payment method on file, unbilled balance).
 * PATCH { name }: rename the ad account.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const ctx = await ensureDeveloperContext(user);
    const account = await ensureAdAccount(
      ctx.organizationId,
      ctx.tenantId ?? MASTER_TENANT_ID,
      ctx.organizationName,
    );
    const [methods, campaigns] = await Promise.all([
      pgQueryStrict<{ n: number; has_default: boolean }>(
        `SELECT count(*)::int AS n,
                COALESCE(bool_or(is_default), false) AS has_default
           FROM public.ad_payment_methods
          WHERE account_id = $1 AND status = 'active'`,
        [account.id],
      ),
      unbilledByCampaign(ctx.organizationId),
    ]);
    return NextResponse.json({
      account,
      organization: { id: ctx.organizationId, name: ctx.organizationName },
      billing: {
        payment_methods: methods[0]?.n ?? 0,
        has_default_method: methods[0]?.has_default ?? false,
        unbilled: campaigns.reduce((sum, c) => sum + c.unbilled, 0),
        campaigns_active: campaigns.filter((c) => c.status === "active").length,
        campaigns_total: campaigns.length,
      },
    });
  } catch {
    return NextResponse.json({ error: "account_unavailable" }, { status: 503 });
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
  const name = String(body.name ?? "").trim();
  if (!name) return NextResponse.json({ error: "name_required" }, { status: 400 });
  try {
    const organizationId = await orgIdForUser(user.id);
    if (!organizationId) return NextResponse.json({ error: "not_found" }, { status: 404 });
    const rows = await pgQueryStrict<AdAccount>(
      `UPDATE public.ad_accounts SET name = $2, updated_at = now()
        WHERE organization_id = $1
        RETURNING id, organization_id, tenant_id, name, status, verified, tier, stripe_customer_id`,
      [organizationId, name],
    );
    if (!rows[0]) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json({ account: rows[0] });
  } catch {
    return NextResponse.json({ error: "account_update_unavailable" }, { status: 503 });
  }
}
