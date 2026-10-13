import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// GET /api/admin/dashboard/widgets — Staff schedules, alerts, grooming records.
// ============================================================================

export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("analytics", "read");
  if (gate) return gate;

  const tenant = resolveTenantId(req);
  const today = new Date().toISOString().slice(0, 10);

  const data = await withPg(async (client) => {
    // Staff schedules: staff + their today's appointment counts
    const { rows: staff } = await client.query(
      `SELECT s.id::text AS id, s.first_name, s.last_name, s.role, s.is_active,
              COUNT(a.id)::int AS today_appointments
       FROM public.crm_staff s
       LEFT JOIN public.crm_appointments a
         ON a.assigned_groomer_id = s.id
         AND a.tenant_id = s.tenant_id
         AND DATE(a.starts_at) = $2::date
       WHERE s.tenant_id = $1 AND s.is_active IS NOT FALSE
       GROUP BY s.id, s.first_name, s.last_name, s.role, s.is_active
       ORDER BY s.first_name`,
      [tenant, today]
    );

    // Alerts: low inventory, failed payments, unassigned appointments
    const alerts: Array<{ id: string; type: string; severity: string; message: string; link: string }> = [];

    // Low inventory (products with stock <= 5)
    const { rows: lowStock } = await client.query(
      `SELECT COUNT(*)::int AS c FROM (
         SELECT ci.id
         FROM public.commerce_catalog_items ci
         LEFT JOIN public.erp_inventory_movements im
           ON im.sku_id = ci.sku AND im.tenant_id = ci.tenant_id
         WHERE ci.tenant_id = $1 AND ci.active IS TRUE
         GROUP BY ci.id
         HAVING COALESCE(SUM(CASE WHEN im.movement_type IN ('sale','damage','scrap','ship') THEN -im.quantity ELSE im.quantity END), 0) <= 5
       ) t`,
      [tenant]
    );
    if (lowStock[0]?.c > 0) {
      alerts.push({
        id: "low-stock",
        type: "inventory",
        severity: "warning",
        message: `${lowStock[0].c} products are low on stock (≤5 units)`,
        link: "/admin/inventory",
      });
    }

    // Failed payments (last 7 days)
    const { rows: failed } = await client.query(
      `SELECT COUNT(*)::int AS c FROM public.commerce_payments
       WHERE tenant_id = $1 AND status = 'failed'
         AND created_at >= now() - interval '7 days'`,
      [tenant]
    );
    if (failed[0]?.c > 0) {
      alerts.push({
        id: "failed-payments",
        type: "payments",
        severity: "error",
        message: `${failed[0].c} failed payments in the last 7 days`,
        link: "/admin/payments",
      });
    }

    // Unassigned appointments (today + future)
    const { rows: unassigned } = await client.query(
      `SELECT COUNT(*)::int AS c FROM public.crm_appointments
       WHERE tenant_id = $1 AND assigned_groomer_id IS NULL
         AND starts_at >= now() AND status NOT IN ('cancelled', 'completed', 'no_show')`,
      [tenant]
    );
    if (unassigned[0]?.c > 0) {
      alerts.push({
        id: "unassigned-appts",
        type: "appointments",
        severity: "info",
        message: `${unassigned[0].c} upcoming appointments need a groomer assigned`,
        link: "/admin/appointments",
      });
    }

    // Grooming records: check if table exists and has data
    let groomingRecords: any[] = [];
    try {
      const { rows: gr } = await client.query(
        `SELECT id::text AS id, created_at::text AS created_at
         FROM public.grooming_records
         WHERE tenant_id = $1
         ORDER BY created_at DESC LIMIT 5`,
        [tenant]
      );
      groomingRecords = gr;
    } catch {
      // Table doesn't exist or no access — honest empty
      groomingRecords = [];
    }

    return {
      staffSchedules: staff.map((s: any) => ({
        id: s.id,
        name: [s.first_name, s.last_name].filter(Boolean).join(" ") || "—",
        role: s.role || "—",
        todayAppointments: s.today_appointments || 0,
        status: s.is_active ? "active" : "inactive",
      })),
      alerts,
      groomingRecords,
    };
  });

  return NextResponse.json(data);
}
