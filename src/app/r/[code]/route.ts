import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { AFFILIATE_COOKIE } from "@/lib/affiliate";
import { getAffiliateSettings } from "@/lib/affiliate-settings";

export const dynamic = "force-dynamic";

/**
 * GET /r/:code — affiliate tracking redirect. Records the click in
 * public.affiliate_clicks, sets the attribution cookie (aap_aff, the
 * mechanism the BL-4 build list names: "attribution (cookie at
 * /r/[code])"), then 307s to the link's destination (relative
 * destinations resolve against the site origin). Shop checkout reads
 * the cookie into Stripe metadata; the webhook's conversion writer
 * resolves it back to this link. Unknown codes go home, cookieless.
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ code: string }> },
) {
  const { code } = await params;
  try {
    const rows = await pgQueryStrict<{ id: string; destination: string }>(
      `SELECT id, destination FROM public.affiliate_links
        WHERE code = $1 AND active = true LIMIT 1`,
      [code],
    );
    const link = rows[0];
    if (!link) return NextResponse.redirect(new URL("/", req.url));
    await pgQueryStrict(
      `INSERT INTO public.affiliate_clicks (link_id, referrer, user_agent)
       VALUES ($1, $2, $3)`,
      [
        link.id,
        req.headers.get("referer") ?? null,
        req.headers.get("user-agent") ?? null,
      ],
    ).catch(() => undefined);
    const dest = link.destination.startsWith("http")
      ? link.destination
      : new URL(link.destination, req.url).toString();
    const res = NextResponse.redirect(dest, 307);
    // Attribution cookie — last click wins; lifetime is the administered
    // program setting (affiliate.cookie_days, default 30).
    const { cookieDays } = await getAffiliateSettings();
    res.cookies.set(AFFILIATE_COOKIE, code, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: cookieDays * 86400,
      secure: process.env.NODE_ENV === "production",
    });
    return res;
  } catch {
    return NextResponse.redirect(new URL("/", req.url));
  }
}
