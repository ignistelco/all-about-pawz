import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { getCurrentUser } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/ads/placements — the real placement inventory (ad_placements)
 * joined to its rate card (ad_rate_card CPM). Before BL-5, ad_placements
 * was read only inside serve and the create form offered invented
 * music-template placements that could never match a served slot; the
 * form now lists exactly the keys serve can price and deliver.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const placements = await pgQueryStrict(
      `SELECT p.key, p.name, p.surface, p.slot,
              r.cpm_cents
         FROM public.ad_placements p
         LEFT JOIN public.ad_rate_card r
           ON r.placement_key = p.key AND r.active = true
        WHERE p.active = true
        ORDER BY p.surface, p.key`,
    );
    return NextResponse.json({ placements });
  } catch {
    return NextResponse.json({ error: "placements_unavailable" }, { status: 503 });
  }
}
