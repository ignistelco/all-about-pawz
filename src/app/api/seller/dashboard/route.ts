import { NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError, scopedRows } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// GET /api/seller/dashboard — the seller dashboard's numbers, all computed
// from the signed-in seller's real stores at read time:
//   · listings — commerce_catalog_items stamped with this seller's id
//   · orders / revenue — commerce_orders attributed via
//     metadata->>'seller_id'. Order totals are TEXT dollars on that
//     table ("$102.00") — there is no total_cents column; the amount is
//     parsed by stripping non-numerics, the same reading the accrual
//     engine and the analytics platform use. (The previous version of
//     this route summed total_cents inside a try/catch, so revenue and
//     the order count silently read 0 forever.)
//   · fulfillment / returns / stock posture — seller_orders (the
//     attribution bridge), seller_return_requests, seller_inventory
//   · money — seller_wallets + seller_payouts (next scheduled payout,
//     lifetime paid), the same ledger rows the Payments pages render.
// Seller identity comes only from sellerContext() (session email →
// sellers row under the tenant); client-supplied ids are never read.
const ORDER_TOTAL_SQL = `NULLIF(regexp_replace(coalesce(o.total_amount, ''), '[^0-9.]', '', 'g'), '')::numeric`;

export async function GET() {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId, seller } = sc.ctx;

    const out = await withPg(async (c) => {
      const [agg, walletRows, payouts] = await Promise.all([
        c.query(
          `SELECT
             (SELECT count(*)::int FROM public.commerce_catalog_items ci
               WHERE ci.tenant_id = $1 AND ci.metadata->>'seller_id' = $2) AS product_count,
             (SELECT count(*)::int FROM public.commerce_orders o
               WHERE o.tenant_id = $1 AND o.metadata->>'seller_id' = $2
                 AND LOWER(o.status) NOT IN ('cancelled', 'canceled')) AS order_count,
             (SELECT COALESCE(SUM(${ORDER_TOTAL_SQL}), 0)::numeric FROM public.commerce_orders o
               WHERE o.tenant_id = $1 AND o.metadata->>'seller_id' = $2
                 AND LOWER(o.status) NOT IN ('cancelled', 'canceled')) AS revenue_dollars,
             (SELECT count(*)::int FROM public.commerce_orders o
               WHERE o.tenant_id = $1 AND o.metadata->>'seller_id' = $2
                 AND LOWER(o.status) NOT IN ('cancelled', 'canceled')
                 AND o.created_at >= now() - interval '30 days') AS orders_30d,
             (SELECT COALESCE(SUM(${ORDER_TOTAL_SQL}), 0)::numeric FROM public.commerce_orders o
               WHERE o.tenant_id = $1 AND o.metadata->>'seller_id' = $2
                 AND LOWER(o.status) NOT IN ('cancelled', 'canceled')
                 AND o.created_at >= now() - interval '30 days') AS revenue_30d_dollars,
             (SELECT count(*)::int FROM public.seller_orders so
               WHERE so.tenant_id = $1 AND so.seller_id = $2::uuid) AS seller_orders_total,
             (SELECT count(*)::int FROM public.seller_orders so
               WHERE so.tenant_id = $1 AND so.seller_id = $2::uuid AND so.is_late) AS seller_orders_late,
             (SELECT count(*)::int FROM public.seller_return_requests rr
               WHERE rr.tenant_id = $1 AND rr.seller_id = $2::uuid
                 AND LOWER(rr.status) NOT IN ('completed', 'closed', 'refunded', 'rejected', 'denied', 'cancelled', 'canceled')) AS returns_open,
             (SELECT count(*)::int FROM public.seller_inventory inv
               WHERE inv.tenant_id = $1 AND inv.seller_id = $2::uuid AND inv.available <= 5) AS low_stock_count,
             (SELECT count(*)::int FROM public.seller_inventory inv
               WHERE inv.tenant_id = $1 AND inv.seller_id = $2::uuid AND inv.available = 0) AS out_of_stock_count`,
          [tenant, sellerId],
        ),
        scopedRows(c, "seller_wallets", sellerId),
        scopedRows(c, "seller_payouts", sellerId),
      ]);

      const a = (agg.rows[0] ?? {}) as Record<string, unknown>;
      const revenueCents = Math.round(Number(a.revenue_dollars ?? 0) * 100);
      const revenue30dCents = Math.round(Number(a.revenue_30d_dollars ?? 0) * 100);

      const upcoming = payouts
        .filter((p) => ["pending", "scheduled", "approved"].includes(String(p.status || "").toLowerCase()))
        .sort((x, y) =>
          String(x.scheduled_at ?? x.created_at ?? "9999").localeCompare(
            String(y.scheduled_at ?? y.created_at ?? "9999"),
          ),
        );
      const next = upcoming[0];
      const lifetimePaidOut = payouts
        .filter((p) => String(p.status) === "paid")
        .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

      const wallet = (walletRows[0] ?? null) as Record<string, unknown> | null;

      return {
        seller: {
          id: sellerId,
          display_name: seller.display_name ?? null,
          status: seller.status ?? null,
        },
        stats: {
          productCount: Number(a.product_count ?? 0),
          orderCount: Number(a.order_count ?? 0),
          revenueCents,
          revenue: `$${(revenueCents / 100).toFixed(2)}`,
          orders30d: Number(a.orders_30d ?? 0),
          revenue30dCents,
          sellerOrdersTotal: Number(a.seller_orders_total ?? 0),
          sellerOrdersLate: Number(a.seller_orders_late ?? 0),
          returnsOpen: Number(a.returns_open ?? 0),
          lowStockCount: Number(a.low_stock_count ?? 0),
          outOfStockCount: Number(a.out_of_stock_count ?? 0),
        },
        wallet: wallet
          ? {
              balance: Number(wallet.balance ?? 0),
              pending_balance: Number(wallet.pending_balance ?? 0),
              currency: String(wallet.currency || "USD"),
            }
          : null,
        nextPayout: next
          ? {
              amount: Number(next.amount ?? 0),
              status: String(next.status ?? ""),
              scheduled_at: (next.scheduled_at as string | null) ?? null,
            }
          : null,
        lifetimePaidOut,
      };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load dashboard" },
      { status: 500 },
    );
  }
}
