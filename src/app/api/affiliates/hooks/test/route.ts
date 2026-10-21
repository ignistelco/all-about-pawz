import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { getCurrentUser } from "@/lib/auth/server";
import { sendAffiliateTest } from "@/lib/affiliate-hooks";

export const dynamic = "force-dynamic";

/**
 * POST /api/affiliates/hooks/test — send a 'ping' event to every active
 * subscription the signed-in affiliate owns and report per-sub results.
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
    const results = await sendAffiliateTest(profile.id);
    return NextResponse.json({ results });
  } catch {
    return NextResponse.json({ error: "hooks_unavailable" }, { status: 503 });
  }
}
