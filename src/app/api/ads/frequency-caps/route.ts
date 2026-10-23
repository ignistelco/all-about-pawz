import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { getCurrentUser } from "@/lib/auth/server";
import { orgIdForUser } from "@/lib/ads-server";

export const dynamic = "force-dynamic";

/**
 * GET /api/ads/frequency-caps — every frequency cap on the org's
 * campaigns (ad_frequency_caps, Y14/U16). Serve already enforces these
 * rows; the campaigns API only exposed them one campaign at a time, so
 * the frequency-capping surface had nothing to list. Writes stay on the
 * campaign PATCH (the cap's owner).
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const organizationId = await orgIdForUser(user.id);
    if (!organizationId) return NextResponse.json({ caps: [] });
    const caps = await pgQueryStrict(
      `SELECT f.id, f.campaign_id, f.scope, f.scope_id, f.max_impressions,
              f.window_hours, f.created_at, c.name AS campaign_name, c.status AS campaign_status
         FROM public.ad_frequency_caps f
         JOIN public.ad_campaigns c ON c.id = f.campaign_id
        WHERE c.organization_id = $1
        ORDER BY f.created_at DESC
        LIMIT 200`,
      [organizationId],
    );
    return NextResponse.json({ caps });
  } catch {
    return NextResponse.json({ error: "frequency_caps_unavailable" }, { status: 503 });
  }
}
