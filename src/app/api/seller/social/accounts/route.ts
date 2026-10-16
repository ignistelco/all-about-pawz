import { NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// ---------------------------------------------------------------------------
// /api/seller/social/accounts — the seller's connected social accounts from
// the social module (public.social_accounts, migration 20261127). Scoped by
// tenant + seller resolved from the session, exactly like every other
// seller route: a seller only ever sees their OWN accounts. When the
// module tables are absent the route answers storeAvailable:false rather
// than faking an empty list.
// ---------------------------------------------------------------------------

export async function GET() {
  const denied = await sellerSectionGuard("social");
  if (denied) return denied;
  const res = await sellerContext();
  if (!res.ok) {
    const e = sellerContextError(res.reason);
    return NextResponse.json({ error: e.error }, { status: e.status });
  }
  const { tenant, sellerId } = res.ctx;
  const out = await withPg(async (c) => {
    const exists = await c.query(
      `SELECT to_regclass('public.social_accounts') IS NOT NULL AS ok`,
    );
    if (!exists.rows[0]?.ok) return { storeAvailable: false, accounts: [] as unknown[] };
    const { rows } = await c.query(
      `SELECT id, platform, platform_account_id, display_name, handle, avatar_url,
              status, access_status, review_state, last_refresh_error, created_at
         FROM public.social_accounts
        WHERE tenant_id = $1 AND seller_id = $2::uuid AND deleted_at IS NULL
        ORDER BY platform, created_at`,
      [tenant, sellerId],
    );
    return { storeAvailable: true, accounts: rows };
  });
  if (!out) return NextResponse.json({ storeAvailable: false, accounts: [] });
  return NextResponse.json(out);
}
