import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { withPg } from "@/lib/crm/enterprise";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/admin/dashboard/kpis
// Dashboard KPI cards: today's appointments, today's revenue, new customers (30d), low inventory.
// Each query is wrapped so a missing table returns 0 instead of 500ing.
export async function GET(req: NextRequest) {
  return withPg(async (client) => {
    const tenant = resolveTenantId(req);
    const safeCount = (rows: any[]) => (rows[0]?.count ? Number(rows[0].count) : 0);
    const safeNum = (rows: any[], key: string) => (rows[0]?.[key] ? Number(rows[0][key]) : 0);

    let todayAppointments = 0;
    let todayRevenue = 0;
    let mtdRevenue = 0;
    let newCustomers30d = 0;
    let lowInventoryCount = 0;

    try {
      todayAppointments = safeCount(
        await client.query(
          `SELECT COUNT(*)::text AS count FROM public.crm_appointments WHERE starts_at::date = CURRENT_DATE AND tenant_id = $1`,
          [tenant],
        ).then(r => r.rows),
      );
    } catch { /* missing table — return 0 */ }

    try {
      todayRevenue = safeNum(
        await client.query(
          `SELECT COALESCE(SUM(amount), 0)::text AS rev FROM public.acct_ar_receipts WHERE created_at::date = CURRENT_DATE AND tenant_id = $1`,
          [tenant],
        ).then(r => r.rows),
        "rev",
      );
    } catch {
      try {
        todayRevenue = safeNum(
          await client.query(
            `SELECT COALESCE(SUM(total), 0)::text AS rev FROM public.commerce_orders WHERE created_at::date = CURRENT_DATE AND tenant_id = $1`,
            [tenant],
          ).then(r => r.rows),
          "rev",
        );
      } catch { /* missing table — return 0 */ }
    }

    try {
      mtdRevenue = safeNum(
        await client.query(
          `SELECT COALESCE(SUM(total), 0)::text AS rev FROM public.commerce_orders WHERE created_at >= date_trunc('month', CURRENT_DATE) AND tenant_id = $1`,
          [tenant],
        ).then(r => r.rows),
        "rev",
      );
    } catch {
      try {
        mtdRevenue = safeNum(
          await client.query(
            `SELECT COALESCE(SUM(amount), 0)::text AS rev FROM public.acct_ar_receipts WHERE created_at >= date_trunc('month', CURRENT_DATE) AND tenant_id = $1`,
            [tenant],
          ).then(r => r.rows),
          "rev",
        );
      } catch { /* missing table — return 0 */ }
    }

    try {
      newCustomers30d = safeCount(
        await client.query(
          `SELECT COUNT(*)::text AS count FROM public.crm_customers WHERE created_at >= NOW() - INTERVAL '30 days' AND tenant_id = $1`,
          [tenant],
        ).then(r => r.rows),
      );
    } catch { /* missing table — return 0 */ }

    try {
      lowInventoryCount = safeCount(
        await client.query(
          `SELECT COUNT(*)::text AS count FROM public.erp_inventory_balances WHERE quantity < reorder_point AND tenant_id = $1`,
          [tenant],
        ).then(r => r.rows),
      );
    } catch { /* missing table — return 0 */ }

    return NextResponse.json({
      data: {
        todayAppointments,
        todayRevenue,
        mtdRevenue,
        newCustomers30d,
        lowInventoryCount,
      },
    });
  });
}
