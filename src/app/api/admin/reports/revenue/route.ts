import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";

export const dynamic = "force-dynamic";

// ============================================================================
// /api/admin/reports/revenue — real revenue telemetry (3.13 Reports).
// Daily revenue for the last 14 days + MTD summary, from commerce_payments
// and commerce_sales. No mock data.
// ============================================================================

export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("accounting", "read");
  if (gate) return gate;
  const tenant = resolveTenantId(req);

  const data = await withPg(async (c) => {
    // Daily revenue, last 14 days, from succeeded/captured payments.
    const { rows: daily } = await c.query(
      `SELECT d.day::date AS day,
              COALESCE(SUM(p.amount), 0)::numeric AS revenue,
              COUNT(p.id)::int AS payments
         FROM generate_series(CURRENT_DATE - INTERVAL '13 days', CURRENT_DATE, INTERVAL '1 day') AS d(day)
         LEFT JOIN public.commerce_payments p
           ON p.tenant_id = $1
          AND p.created_at::date = d.day::date
          AND p.status IN ('succeeded','captured')
        GROUP BY d.day ORDER BY d.day`,
      [tenant]
    );
    // MTD totals.
    const { rows: mtd } = await c.query(
      `SELECT COALESCE(SUM(amount),0)::numeric AS mtd_revenue,
              COUNT(id)::int AS mtd_payments,
              COALESCE(AVG(amount),0)::numeric AS avg_ticket
         FROM public.commerce_payments
        WHERE tenant_id = $1 AND status IN ('succeeded','captured')
          AND created_at >= date_trunc('month', CURRENT_DATE)`,
      [tenant]
    );
    // Disputes YTD (for the revenue report's dispute line).
    const { rows: disp } = await c.query(
      `SELECT COUNT(id)::int AS ytd_disputes, COALESCE(SUM(amount),0)::numeric AS ytd_dispute_amount
         FROM public.commerce_disputes
        WHERE tenant_id = $1 AND opened_at >= date_trunc('year', CURRENT_DATE)`,
      [tenant]
    );
    return { daily, mtd: mtd[0] || {}, disputes: disp[0] || {} };
  });

  return NextResponse.json(data ?? { daily: [], mtd: {}, disputes: {} });
}
