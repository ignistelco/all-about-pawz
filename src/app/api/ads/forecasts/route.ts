import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { getCurrentUser } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/ads/forecasts — the inventory forecasting engine surface
 * (ad_inventory_forecasts, U19 + the inventory leg of Y13). One entry
 * per active placement: the next 14 days of projected vs booked
 * impressions from the forecast table, plus the placement's live rate.
 * A placement with no forecast rows reports has_forecast=false and
 * zeros — the engine has not projected it yet; nothing is invented.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const rows = await pgQueryStrict(
      `SELECT p.id AS placement_id, p.key, p.name,
              COALESCE(r.cpm_cents, df.cpm_cents, 0) AS cpm_cents,
              COALESCE(f.projected, 0)::float AS projected,
              COALESCE(f.booked, 0)::float AS booked,
              COALESCE(f.days, 0)::int AS forecast_days
         FROM public.ad_placements p
         LEFT JOIN public.ad_rate_card r
           ON r.placement_key = p.key AND r.active = true
         LEFT JOIN public.ad_rate_card df
           ON df.placement_key = 'default' AND df.active = true
         LEFT JOIN (
           SELECT placement_id,
                  sum(projected_impressions) AS projected,
                  sum(booked_impressions) AS booked,
                  count(*) AS days
             FROM public.ad_inventory_forecasts
            WHERE date >= CURRENT_DATE AND date < CURRENT_DATE + 14
            GROUP BY placement_id
         ) f ON f.placement_id = p.id
        WHERE p.active = true
        ORDER BY p.key`,
    );
    const placements = rows.map((r) => ({
      placement_id: r.placement_id,
      key: r.key,
      name: r.name,
      cpm_cents: Number(r.cpm_cents),
      projected: Number(r.projected),
      booked: Number(r.booked),
      available: Math.max(0, Number(r.projected) - Number(r.booked)),
      has_forecast: Number(r.forecast_days) > 0,
    }));
    return NextResponse.json({
      placements,
      totals: {
        projected: placements.reduce((a, p) => a + p.projected, 0),
        booked: placements.reduce((a, p) => a + p.booked, 0),
        available: placements.reduce((a, p) => a + p.available, 0),
      },
    });
  } catch {
    return NextResponse.json({ error: "forecasts_unavailable" }, { status: 503 });
  }
}
