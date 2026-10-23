import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { getCurrentUser } from "@/lib/auth/server";
import { PayoutExecutionError, requestAffiliatePayout } from "@/lib/affiliate";

export const dynamic = "force-dynamic";

/**
 * POST /api/affiliates/payouts — the affiliate requests a payout of
 * their full available balance (approved commissions not yet attached
 * to a payout). The request writes the affiliate_payouts row and
 * attaches exactly those commissions; execution is the admin desk's
 * leg (lib/affiliate.ts executeAffiliatePayout). Named errors surface
 * as-is: NO_PAYOUT_METHOD / NO_BALANCE / BELOW_THRESHOLD are program
 * states the dashboard renders, not 500s.
 */
export async function POST() {
  const user = await getCurrentUser();
  if (!user?.email) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const profiles = await pgQueryStrict<{ id: string }>(
      `SELECT id FROM public.affiliate_profiles WHERE email = $1 LIMIT 1`,
      [user.email.toLowerCase()],
    );
    const profile = profiles[0];
    if (!profile) return NextResponse.json({ error: "no_application" }, { status: 403 });
    const payout = await requestAffiliatePayout(profile.id);
    return NextResponse.json({ payout });
  } catch (e) {
    if (e instanceof PayoutExecutionError) {
      return NextResponse.json(
        { error: e.code, message: e.message },
        { status: e.code === "NOT_FOUND" ? 404 : 400 },
      );
    }
    return NextResponse.json({ error: "payouts_unavailable" }, { status: 503 });
  }
}
