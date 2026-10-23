import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";

export const dynamic = "force-dynamic";

/**
 * GET /l/[slug] — the public smart-link resolver (W8). Looks the slug
 * up in ad_smart_links, counts the click on the row, and redirects to
 * the destination. Inactive or unknown slugs 404 — a paused link stops
 * resolving the moment it is switched off in the portal.
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  try {
    const rows = await pgQueryStrict<{ id: string; destination_url: string }>(
      `SELECT id, destination_url FROM public.ad_smart_links
        WHERE slug = $1 AND active = true LIMIT 1`,
      [slug],
    );
    if (!rows[0]) return NextResponse.json({ error: "link_not_found" }, { status: 404 });
    await pgQueryStrict(
      `UPDATE public.ad_smart_links SET clicks = clicks + 1, updated_at = now() WHERE id = $1`,
      [rows[0].id],
    ).catch(() => undefined);
    return NextResponse.redirect(rows[0].destination_url, 302);
  } catch {
    return NextResponse.json({ error: "link_unavailable" }, { status: 503 });
  }
}
