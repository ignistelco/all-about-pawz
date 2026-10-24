// ---------------------------------------------------------------------------
// sellers/advertising.ts — shared helpers for the /api/seller/advertising*
// routes (§15). The campaign / enrollment / reward stores are created by
// migrations 20261103 + 20261104 (applied live via the
// Management API); until they are applied every advertising route answers
// the honest 503 below (the account notification-preferences pattern)
// and never fakes a row.
// ---------------------------------------------------------------------------

import { NextResponse } from "next/server";

/** The gate message for a seller with no advertising unlock yet.
 * Advertising is SELF-SERVE (the owner's ruling): the advertiser
 * account is the unlock, created by the user in the Ad Center —
 * there is no enrollment review and no one to contact. */
export const ADVERTISING_NOT_GRANTED =
  "Advertising isn't active for your account yet. Activate it in the Ad Center — one advertiser account per user, created self-serve at /ads/onboarding; the account itself is the unlock. A suspended advertiser can't launch until reinstated.";

export const CAMPAIGN_TYPES = ["sponsored", "sem", "flash"] as const;
export const CAMPAIGN_STATUSES = ["draft", "active", "paused", "ended"] as const;

export function isMissingAdvertisingTable(e: unknown): boolean {
  const code = (e as { code?: string })?.code;
  const msg = e instanceof Error ? e.message : String(e);
  return code === "42P01" || (/seller_ad_|seller_sales_rewards/.test(msg) && /does not exist/.test(msg));
}

export function advertisingStoreMissing() {
  return NextResponse.json(
    {
      error:
        "Advertising campaigns are not available yet — the advertising stores (migrations 20261103 and 20261104) have not been applied to the database.",
      code: "advertising_store_missing",
    },
    { status: 503 },
  );
}

/** The seller's live advertising capability — ONE definition for
 * every surface (this helper is what the shell, the overview, and
 * the campaigns door all read): the seller_capabilities flag (the
 * admin-granted path) OR an active advertiser account held by the
 * signed-in user (K1: the ad_advertisers row IS the upgrade, created
 * self-serve in the Ad Center). The two sources disagreed before —
 * the shell OR'd them while these routes read the flag alone, so an
 * Ad Center advertiser was told in the seller portal to "ask about
 * advertising". Never again: one function, one answer. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function advertisingCapability(c: any, tenant: string, sellerId: string, userId?: string | null) {
  const res = await c.query(
    `SELECT is_pro, pro_tier, can_advertise, can_bulk_import, status
       FROM public.seller_capabilities
      WHERE tenant_id = $1 AND seller_id = $2::uuid
      LIMIT 1`,
    [tenant, sellerId],
  );
  const row = (res.rows[0] as Record<string, unknown>) || null;
  let canAdvertise = Boolean(row?.can_advertise);
  if (!canAdvertise && userId) {
    const adv = await c.query(
      `SELECT 1 FROM public.ad_advertisers
        WHERE user_id = $1 AND status = 'active' LIMIT 1`,
      [userId],
    );
    canAdvertise = Boolean(adv.rows[0]);
  }
  return {
    row,
    canAdvertise,
  };
}
