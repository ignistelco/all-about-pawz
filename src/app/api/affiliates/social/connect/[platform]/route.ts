import { NextRequest, NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { getCurrentUser } from "@/lib/auth/server";
import {
  AffiliateSocialError,
  startAffiliateSocialConnect,
} from "@/lib/affiliate-social";

export const dynamic = "force-dynamic";

/**
 * GET /api/affiliates/social/connect/[platform] — begin OAuth for the
 * signed-in affiliate. Mints an affiliate-scoped state and redirects to
 * the platform; the platform returns to the SHARED seller callback URL
 * (the only callback the platform apps whitelist), which branches to
 * the affiliate completion when the state is affiliate-owned.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ platform: string }> },
) {
  const { platform } = await params;
  const back = (qs: string) =>
    NextResponse.redirect(new URL(`/affiliate/dashboard?view=social&${qs}`, req.url));
  const user = await getCurrentUser().catch(() => null);
  if (!user?.email) {
    return NextResponse.redirect(new URL("/affiliate/signin", req.url));
  }
  const profiles = await pgQueryStrict<{ id: string }>(
    `SELECT id FROM public.affiliate_profiles WHERE email = $1 LIMIT 1`,
    [user.email.toLowerCase()],
  ).catch(() => [] as { id: string }[]);
  const profile = profiles[0];
  if (!profile) return back("error=" + encodeURIComponent("No affiliate application found for your account."));
  try {
    const url = await startAffiliateSocialConnect(profile.id, platform, {
      shop: req.nextUrl.searchParams.get("shop")?.trim().toLowerCase() || undefined,
      origin: new URL(req.url).origin,
    });
    return NextResponse.redirect(url);
  } catch (e) {
    if (e instanceof AffiliateSocialError) {
      return back("error=" + encodeURIComponent(e.message));
    }
    return back("error=" + encodeURIComponent("Could not start the connection. Try again."));
  }
}
