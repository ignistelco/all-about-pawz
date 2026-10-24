import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { getCurrentUser } from "@/lib/auth/server";
import {
  AffiliatePromoError,
  getAffiliatePromoState,
  issueAffiliatePromoCode,
} from "@/lib/affiliate-promo";

export const dynamic = "force-dynamic";

async function profileIdForUser(): Promise<string | null> {
  const user = await getCurrentUser();
  if (!user?.email) return null;
  const profiles = await pgQueryStrict<{ id: string }>(
    `SELECT id FROM public.affiliate_profiles WHERE email = $1 LIMIT 1`,
    [user.email.toLowerCase()],
  );
  return profiles[0]?.id ?? null;
}

/**
 * GET /api/affiliates/promo-code — the affiliate's promo-code state:
 * whether the program has enabled codes (the owner sets the discount
 * percent), their active code, and its redemption count.
 */
export async function GET() {
  const profileId = await profileIdForUser().catch(() => null);
  if (!profileId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const state = await getAffiliatePromoState(profileId);
    return NextResponse.json({ promo: state });
  } catch {
    return NextResponse.json({ error: "promo_unavailable" }, { status: 503 });
  }
}

/**
 * POST /api/affiliates/promo-code { code } — issue (or replace) the
 * affiliate's promo code. The code is a real coupon under the program
 * promotion: it discounts at checkout and attributes the sale to this
 * affiliate when no tracking-cookie attribution exists. Replacing a
 * code retires the previous one.
 */
export async function POST(req: Request) {
  const profileId = await profileIdForUser().catch(() => null);
  if (!profileId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const body = (await req.json().catch(() => null)) as { code?: string } | null;
  if (!body?.code) {
    return NextResponse.json({ error: "code_required" }, { status: 400 });
  }
  try {
    const state = await issueAffiliatePromoCode(profileId, body.code);
    return NextResponse.json({ promo: state });
  } catch (e) {
    if (e instanceof AffiliatePromoError) {
      return NextResponse.json(
        { error: e.code, message: e.message },
        { status: e.code === "NOT_FOUND" ? 404 : 400 },
      );
    }
    return NextResponse.json({ error: "promo_unavailable" }, { status: 503 });
  }
}
