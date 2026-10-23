import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { MASTER_TENANT_ID } from "@/lib/site-tenant";
import { getCurrentUser } from "@/lib/auth/server";
import { getAffiliateSettings, nextPayoutDate } from "@/lib/affiliate-settings";
import { affiliateAvailableBalance } from "@/lib/affiliate";

export const dynamic = "force-dynamic";

/**
 * GET /api/affiliates/dashboard — the signed-in affiliate's real data:
 * profile (claimed by email on first sign-in), tracking links with
 * click + conversion + earned figures, commission totals in real
 * windows (MTD / YTD / lifetime, pending vs approved vs paid kept
 * separate), the commission ledger, payouts + payout methods, the
 * available (approved, unattached) balance, notifications, top
 * products by attributed orders, a 30-day click/conversion series,
 * and the administered program settings that govern the affiliate's
 * money (rate, attribution window, payout threshold + next run date,
 * tier progress). Honest empty states throughout: no application on
 * file returns { profile: null }.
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
      profile.user_id = user.id;
    }
    const aid = profile.id as string;
    const settings = await getAffiliateSettings();
    const [
      links,
      totalsRows,
      ledger,
      payouts,
      payoutMethods,
      products,
      productPerformance,
      notifications,
      seriesClicks,
      seriesConversions,
    ] = await Promise.all([
      pgQueryStrict(
        `SELECT l.id, l.code, l.destination, l.label, l.sub_id, l.active, l.created_at,
                (SELECT count(*)::int FROM public.affiliate_clicks c WHERE c.link_id = l.id) AS clicks,
                (SELECT count(*)::int FROM public.affiliate_conversions v WHERE v.link_id = l.id) AS conversions,
                (SELECT COALESCE(SUM(cm.amount_cents), 0)::int
                   FROM public.affiliate_conversions v
                   JOIN public.affiliate_commissions cm ON cm.conversion_id = v.id
                  WHERE v.link_id = l.id AND cm.status IN ('approved','paid')) AS earned_cents
           FROM public.affiliate_links l
          WHERE l.affiliate_id = $1 ORDER BY l.created_at DESC LIMIT 50`,
        [aid],
      ),
      pgQueryStrict<{
        earned_cents: number;
        paid_cents: number;
        pending_cents: number;
        earned_mtd_cents: number;
        earned_ytd_cents: number;
      }>(
        `SELECT
           COALESCE(SUM(amount_cents) FILTER (WHERE status IN ('approved','paid')), 0)::int AS earned_cents,
           COALESCE(SUM(amount_cents) FILTER (WHERE status = 'paid'), 0)::int AS paid_cents,
           COALESCE(SUM(amount_cents) FILTER (WHERE status = 'pending'), 0)::int AS pending_cents,
           COALESCE(SUM(amount_cents) FILTER (WHERE status IN ('approved','paid') AND created_at >= date_trunc('month', now())), 0)::int AS earned_mtd_cents,
           COALESCE(SUM(amount_cents) FILTER (WHERE status IN ('approved','paid') AND created_at >= date_trunc('year', now())), 0)::int AS earned_ytd_cents
           FROM public.affiliate_commissions WHERE affiliate_id = $1`,
        [aid],
      ),
      pgQueryStrict(
        `SELECT id, amount_cents, status, description, payout_id, created_at
           FROM public.affiliate_commissions WHERE affiliate_id = $1
          ORDER BY created_at DESC LIMIT 50`,
        [aid],
      ),
      pgQueryStrict(
        `SELECT id, amount_cents, status, method, created_at, paid_at
           FROM public.affiliate_payouts WHERE affiliate_id = $1
          ORDER BY created_at DESC LIMIT 25`,
        [aid],
      ),
      pgQueryStrict(
        `SELECT id, method_type, is_default, created_at,
                CASE WHEN method_type = 'stripe'
                     THEN jsonb_build_object('stripe_account_last4', right(details->>'stripe_account_id', 4))
                     ELSE details END AS details
           FROM public.affiliate_payout_methods WHERE affiliate_id = $1
          ORDER BY is_default DESC, created_at DESC LIMIT 10`,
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
      pgQueryStrict(
        `SELECT oi.product_id, oi.name,
                count(DISTINCT oi.order_id)::int AS orders,
                COALESCE(SUM(oi.quantity), 0)::int AS units,
                COALESCE(SUM(CASE WHEN oi.unit_price ~ '^[0-9]+(\\.[0-9]+)?$'
                                  THEN oi.unit_price::numeric * oi.quantity ELSE 0 END), 0)::float AS revenue
           FROM public.affiliate_conversions v
           JOIN public.commerce_order_items oi ON oi.order_id = v.order_id
          WHERE v.affiliate_id = $1
          GROUP BY oi.product_id, oi.name
          ORDER BY orders DESC, revenue DESC LIMIT 10`,
        [aid],
      ),
      profile.user_id
        ? pgQueryStrict(
            `SELECT id, notification_type, title, body, is_read, created_at
               FROM public.user_notifications
              WHERE user_id = $1 AND notification_type LIKE 'affiliate%'
              ORDER BY created_at DESC LIMIT 20`,
            [profile.user_id],
          ).catch(() => [])
        : Promise.resolve([]),
      pgQueryStrict<{ day: string; n: number }>(
        `SELECT c.created_at::date::text AS day, count(*)::int AS n
           FROM public.affiliate_clicks c
           JOIN public.affiliate_links l ON l.id = c.link_id
          WHERE l.affiliate_id = $1 AND c.created_at >= current_date - 29
          GROUP BY 1 ORDER BY 1`,
        [aid],
      ),
      pgQueryStrict<{ day: string; n: number }>(
        `SELECT created_at::date::text AS day, count(*)::int AS n
           FROM public.affiliate_conversions
          WHERE affiliate_id = $1 AND created_at >= current_date - 29
          GROUP BY 1 ORDER BY 1`,
        [aid],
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
    const available = await affiliateAvailableBalance(aid);

    const clicks = clickTotal[0]?.n ?? 0;
    const conversions = convTotal[0]?.n ?? 0;
    const t = totalsRows[0] ?? {
      earned_cents: 0,
      paid_cents: 0,
      pending_cents: 0,
      earned_mtd_cents: 0,
      earned_ytd_cents: 0,
    };

    // Tier progress — only when the owner has administered thresholds.
    let tierProgress: {
      current: string;
      next: string | null;
      next_threshold_cents: number | null;
      earned_cents: number;
      pct: number;
    } | null = null;
    if (settings.tierThresholds) {
      const tiers = Object.entries(settings.tierThresholds).sort(
        (a, b) => a[1] - b[1],
      );
      const next = tiers.find(([, threshold]) => threshold > t.earned_cents);
      tierProgress = {
        current: String(profile.tier),
        next: next ? next[0] : null,
        next_threshold_cents: next ? next[1] : null,
        earned_cents: t.earned_cents,
        pct: next
          ? Math.min(100, Math.floor((t.earned_cents / next[1]) * 100))
          : 100,
      };
    }

    // 30-day series, zero-filled so the chart never lies by omission.
    const clickByDay = new Map(seriesClicks.map((r) => [r.day, r.n]));
    const convByDay = new Map(seriesConversions.map((r) => [r.day, r.n]));
    const series: { day: string; clicks: number; conversions: number }[] = [];
    for (let i = 29; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      series.push({
        day: key,
        clicks: clickByDay.get(key) ?? 0,
        conversions: convByDay.get(key) ?? 0,
      });
    }

    return NextResponse.json({
      profile,
      links,
      totals: {
        ...t,
        clicks,
        conversions,
        conversion_rate: clicks > 0 ? conversions / clicks : 0,
        available_cents: available,
      },
      program: {
        rate_bps: settings.commissionRateBps,
        cookie_days: settings.cookieDays,
        payout_threshold_cents: settings.payoutThresholdCents,
        payout_day_of_month: settings.payoutDayOfMonth,
        next_payout_date: nextPayoutDate(settings.payoutDayOfMonth),
      },
      tier_progress: tierProgress,
      ledger,
      payouts,
      payout_methods: payoutMethods,
      products,
      product_performance: productPerformance,
      notifications,
      series,
    });
  } catch {
    return NextResponse.json({ error: "dashboard_unavailable" }, { status: 503 });
  }
}
