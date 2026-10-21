import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { MASTER_TENANT_ID } from "@/lib/site-tenant";
import { getCurrentUser } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/affiliates/dashboard — the signed-in affiliate's real data:
 * profile (claimed by email on first sign-in), tracking links with click
 * counts, commission totals + ledger, payouts, and a starter product set
 * from the live catalog. Honest empty states throughout: no application
 * on file returns { profile: null } and the dashboard shows the apply state.
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user?.email) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const profiles = await pgQueryStrict<Record<string, unknown>>(
      `SELECT * FROM public.affiliate_profiles WHERE email = $1 LIMIT 1`,
      [user.email.toLowerCase()],
    );
    const profile = profiles[0] ?? null;
    if (!profile) return NextResponse.json({ profile: null });
    if (!profile.user_id) {
      await pgQueryStrict(
        `UPDATE public.affiliate_profiles SET user_id = $1, updated_at = now() WHERE id = $2`,
        [user.id, profile.id],
      ).catch(() => undefined);
    }
    const aid = profile.id as string;
    const [links, totals, ledger, payouts, products] = await Promise.all([
      pgQueryStrict(
        `SELECT l.id, l.code, l.destination, l.label, l.active, l.created_at,
                (SELECT count(*)::int FROM public.affiliate_clicks c WHERE c.link_id = l.id) AS clicks
           FROM public.affiliate_links l
          WHERE l.affiliate_id = $1 ORDER BY l.created_at DESC LIMIT 50`,
        [aid],
      ),
      pgQueryStrict<{ earned_cents: number; pending_cents: number; clicks: number; conversions: number }>(
        `SELECT
           COALESCE(SUM(amount_cents) FILTER (WHERE status IN ('approved','paid')), 0)::int AS earned_cents,
           COALESCE(SUM(amount_cents) FILTER (WHERE status = 'pending'), 0)::int AS pending_cents,
           0::int AS clicks, 0::int AS conversions
           FROM public.affiliate_commissions WHERE affiliate_id = $1`,
        [aid],
      ),
      pgQueryStrict(
        `SELECT id, amount_cents, status, description, created_at
           FROM public.affiliate_commissions WHERE affiliate_id = $1
          ORDER BY created_at DESC LIMIT 25`,
        [aid],
      ),
      pgQueryStrict(
        `SELECT id, amount_cents, status, method, created_at, paid_at
           FROM public.affiliate_payouts WHERE affiliate_id = $1
          ORDER BY created_at DESC LIMIT 25`,
        [aid],
      ),
      pgQueryStrict(
        `SELECT i.id, i.name, i.brand, p.price
           FROM public.commerce_catalog_items i
           LEFT JOIN public.commerce_prices p
             ON p.catalog_item_id = i.id AND p.tenant_id = i.tenant_id
          WHERE i.tenant_id = $1 AND i.active = true AND i.ecommerce_enabled = true
          ORDER BY i.is_best_seller DESC, i.name ASC LIMIT 12`,
        [MASTER_TENANT_ID],
      ),
    ]);
    const clickTotal = await pgQueryStrict<{ n: number }>(
      `SELECT count(*)::int AS n FROM public.affiliate_clicks c
         JOIN public.affiliate_links l ON l.id = c.link_id
        WHERE l.affiliate_id = $1`,
      [aid],
    );
    const convTotal = await pgQueryStrict<{ n: number }>(
      `SELECT count(*)::int AS n FROM public.affiliate_conversions WHERE affiliate_id = $1`,
      [aid],
    );
    return NextResponse.json({
      profile,
      links,
      totals: {
        ...(totals[0] ?? { earned_cents: 0, pending_cents: 0 }),
        clicks: clickTotal[0]?.n ?? 0,
        conversions: convTotal[0]?.n ?? 0,
      },
      ledger,
      payouts,
      products,
    });
  } catch {
    return NextResponse.json({ error: "dashboard_unavailable" }, { status: 503 });
  }
}
