import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";

export const dynamic = "force-dynamic";

/**
 * GET /r/:code — affiliate tracking redirect. Records the click in
 * public.affiliate_clicks, then 307s to the link's destination (relative
 * destinations resolve against the site origin). Unknown codes go home.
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
    return NextResponse.redirect(dest, 307);
  } catch {
    return NextResponse.redirect(new URL("/", req.url));
  }
}
