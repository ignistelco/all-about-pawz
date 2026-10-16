// ---------------------------------------------------------------------------
// sellers/advertising.ts — shared helpers for the /api/seller/advertising*
// routes (§15). The campaign / enrollment / reward stores are created by
// migrations 20261098 + 20261099, which are written but NOT applied by
// this branch; until they are applied every advertising route answers
// the honest 503 below (the account notification-preferences pattern)
// and never fakes a row.
// ---------------------------------------------------------------------------

import { NextResponse } from "next/server";

/** The honest gate message the advertising/business page uses. */
export const ADVERTISING_NOT_GRANTED =
  "Advertising isn't enabled for your account yet — advertising is a granted capability, and the grant hasn't been made yet. Enroll from the advertising business page to request it.";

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
        "Advertising campaigns are not available yet — the advertising stores (migrations 20261098 and 20261099) have not been applied to the database.",
      code: "advertising_store_missing",
    },
    { status: 503 },
  );
}

/** The seller's live advertising capability, from seller_capabilities. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function advertisingCapability(c: any, tenant: string, sellerId: string) {
  const res = await c.query(
    `SELECT is_pro, pro_tier, can_advertise, can_bulk_import, status
       FROM public.seller_capabilities
      WHERE tenant_id = $1 AND seller_id = $2::uuid
      LIMIT 1`,
    [tenant, sellerId],
  );
  const row = (res.rows[0] as Record<string, unknown>) || null;
  return {
    row,
    canAdvertise: Boolean(row?.can_advertise),
  };
}
